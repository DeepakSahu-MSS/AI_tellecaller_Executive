using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;

namespace AI_tellecaller_Executive.Controllers;

[ApiController]
[Route("api/[controller]")]
public class ChatController : ControllerBase
{
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _configuration;
    private readonly ILogger<ChatController> _logger;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    public ChatController(
        IHttpClientFactory httpClientFactory,
        IConfiguration configuration,
        ILogger<ChatController> logger)
    {
        _httpClientFactory = httpClientFactory;
        _configuration = configuration;
        _logger = logger;
    }

    [HttpPost]
    public async Task<IActionResult> Send([FromBody] ChatRequest request, CancellationToken cancellationToken)
    {
        if (request is null || request.Messages is null || request.Messages.Count == 0)
        {
            return BadRequest(new { error = "messages array is required" });
        }

        var model = string.IsNullOrWhiteSpace(request.Model)
            ? _configuration["Ollama:Model"] ?? "llama3"
            : request.Model;

        var ollamaPayload = new OllamaChatRequest
        {
            Model = model,
            Stream = false,
            Messages = request.Messages
                .Select(m => new OllamaMessage { Role = m.Role, Content = m.Content })
                .ToList()
        };

        var client = _httpClientFactory.CreateClient("Ollama");

        try
        {
            var json = JsonSerializer.Serialize(ollamaPayload, JsonOptions);
            using var content = new StringContent(json, Encoding.UTF8, "application/json");

            using var response = await client.PostAsync("/api/chat", content, cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                _logger.LogError("Ollama returned {Status}: {Body}", response.StatusCode, body);
                return StatusCode((int)response.StatusCode, new { error = "Ollama request failed", details = body });
            }

            var ollamaResponse = JsonSerializer.Deserialize<OllamaChatResponse>(body, JsonOptions);
            var reply = ollamaResponse?.Message?.Content ?? string.Empty;

            return Ok(new ChatResponse { Reply = reply, Model = model });
        }
        catch (HttpRequestException ex)
        {
            _logger.LogError(ex, "Failed to reach Ollama");
            return StatusCode(502, new { error = "Cannot reach Ollama. Is it running on localhost:11434?", details = ex.Message });
        }
    }

    [HttpPost("stream")]
    public async Task Stream([FromBody] ChatRequest request, CancellationToken cancellationToken)
    {
        Response.ContentType = "text/event-stream";
        Response.Headers["Cache-Control"] = "no-cache";
        Response.Headers["X-Accel-Buffering"] = "no";

        if (request is null || request.Messages is null || request.Messages.Count == 0)
        {
            await WriteSse("error", "messages array is required");
            return;
        }

        var model = string.IsNullOrWhiteSpace(request.Model)
            ? _configuration["Ollama:Model"] ?? "llama3"
            : request.Model;

        var ollamaPayload = new OllamaChatRequest
        {
            Model = model,
            Stream = true,
            Messages = request.Messages
                .Select(m => new OllamaMessage { Role = m.Role, Content = m.Content })
                .ToList()
        };

        var client = _httpClientFactory.CreateClient("Ollama");
        var json = JsonSerializer.Serialize(ollamaPayload, JsonOptions);
        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, "/api/chat")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };

        using var response = await client.SendAsync(httpRequest, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            var err = await response.Content.ReadAsStringAsync(cancellationToken);
            await WriteSse("error", $"Ollama returned {(int)response.StatusCode}: {err}");
            return;
        }

        var buffer = new StringBuilder();
        var fullReply = new StringBuilder();
        var sentenceTerminators = new[] { '.', '!', '?', '\n' };

        using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var reader = new StreamReader(stream);

        while (!reader.EndOfStream && !cancellationToken.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(cancellationToken);
            if (string.IsNullOrWhiteSpace(line)) continue;

            OllamaChatResponse? chunk;
            try { chunk = JsonSerializer.Deserialize<OllamaChatResponse>(line, JsonOptions); }
            catch { continue; }

            var token = chunk?.Message?.Content;
            if (string.IsNullOrEmpty(token)) continue;

            buffer.Append(token);
            fullReply.Append(token);

            // Emit any complete sentences in the buffer.
            while (true)
            {
                var text = buffer.ToString();
                var idx = -1;
                for (int i = 0; i < text.Length; i++)
                {
                    if (Array.IndexOf(sentenceTerminators, text[i]) >= 0) { idx = i; break; }
                }
                if (idx < 0) break;

                var sentence = text.Substring(0, idx + 1).Trim();
                buffer.Remove(0, idx + 1);
                if (!string.IsNullOrEmpty(sentence))
                {
                    await WriteSse("sentence", sentence);
                }
            }
        }

        var tail = buffer.ToString().Trim();
        if (!string.IsNullOrEmpty(tail))
        {
            await WriteSse("sentence", tail);
        }
        await WriteSse("done", fullReply.ToString());
    }

    private async Task WriteSse(string evt, string data)
    {
        var payload = JsonSerializer.Serialize(new { data });
        await Response.WriteAsync($"event: {evt}\n", HttpContext.RequestAborted);
        await Response.WriteAsync($"data: {payload}\n\n", HttpContext.RequestAborted);
        await Response.Body.FlushAsync(HttpContext.RequestAborted);
    }

    [HttpGet("health")]
    public async Task<IActionResult> Health(CancellationToken cancellationToken)
    {
        var client = _httpClientFactory.CreateClient("Ollama");
        try
        {
            using var response = await client.GetAsync("/api/tags", cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            return Ok(new { ollamaReachable = response.IsSuccessStatusCode, tags = body });
        }
        catch (Exception ex)
        {
            return Ok(new { ollamaReachable = false, error = ex.Message });
        }
    }

    [HttpPost("tts")]
    public async Task<IActionResult> Tts([FromBody] TtsRequest request, CancellationToken cancellationToken)
    {
        if (request is null || string.IsNullOrWhiteSpace(request.Text))
        {
            return BadRequest(new { error = "text is required" });
        }

        var scriptPath = Path.Combine(AppContext.BaseDirectory, "Scripts", "tts_speak.py");
        if (!System.IO.File.Exists(scriptPath))
        {
            scriptPath = Path.Combine(Directory.GetCurrentDirectory(), "Scripts", "tts_speak.py");
        }

        var python = _configuration["Whisper:Python"] ?? "python";
        var psi = new ProcessStartInfo
        {
            FileName = python,
            ArgumentList = { scriptPath },
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        psi.EnvironmentVariables["TTS_VOICE"] = request.Voice ?? _configuration["Tts:Voice"] ?? "en-IN-NeerjaNeural";
        psi.EnvironmentVariables["TTS_RATE"] = request.Rate ?? _configuration["Tts:Rate"] ?? "+0%";
        psi.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";

        using var proc = Process.Start(psi);
        if (proc is null)
        {
            return StatusCode(500, new { error = "Failed to start python process" });
        }

        await proc.StandardInput.WriteAsync(request.Text);
        proc.StandardInput.Close();

        using var ms = new MemoryStream();
        await proc.StandardOutput.BaseStream.CopyToAsync(ms, cancellationToken);
        var stderr = await proc.StandardError.ReadToEndAsync();
        await proc.WaitForExitAsync(cancellationToken);

        if (proc.ExitCode != 0 || ms.Length == 0)
        {
            _logger.LogError("TTS failed ({Code}): {Err}", proc.ExitCode, stderr);
            return StatusCode(500, new { error = "TTS failed", details = stderr });
        }

        return File(ms.ToArray(), "audio/mpeg");
    }

    [HttpPost("transcribe")]
    [RequestSizeLimit(25 * 1024 * 1024)]
    public async Task<IActionResult> Transcribe([FromForm] IFormFile? audio, CancellationToken cancellationToken)
    {
        if (audio is null || audio.Length == 0)
        {
            return BadRequest(new { error = "audio file is required (multipart field 'audio')" });
        }

        var ext = Path.GetExtension(audio.FileName);
        if (string.IsNullOrWhiteSpace(ext)) ext = ".webm";
        var tempPath = Path.Combine(Path.GetTempPath(), $"voice_{Guid.NewGuid():N}{ext}");

        try
        {
            await using (var stream = System.IO.File.Create(tempPath))
            {
                await audio.CopyToAsync(stream, cancellationToken);
            }

            var scriptPath = Path.Combine(AppContext.BaseDirectory, "Scripts", "transcribe_audio.py");
            if (!System.IO.File.Exists(scriptPath))
            {
                scriptPath = Path.Combine(Directory.GetCurrentDirectory(), "Scripts", "transcribe_audio.py");
            }

            var python = _configuration["Whisper:Python"] ?? "python";
            var psi = new ProcessStartInfo
            {
                FileName = python,
                ArgumentList = { scriptPath, tempPath },
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            psi.EnvironmentVariables["WHISPER_MODEL"] = _configuration["Whisper:Model"] ?? "tiny.en";
            var ffmpegBin = _configuration["Whisper:FfmpegBin"];
            if (!string.IsNullOrWhiteSpace(ffmpegBin) && Directory.Exists(ffmpegBin))
            {
                var existingPath = psi.EnvironmentVariables["PATH"] ?? Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
                psi.EnvironmentVariables["PATH"] = ffmpegBin + Path.PathSeparator + existingPath;
            }

            using var proc = Process.Start(psi);
            if (proc is null)
            {
                return StatusCode(500, new { error = "Failed to start python process" });
            }

            var stdoutTask = proc.StandardOutput.ReadToEndAsync();
            var stderrTask = proc.StandardError.ReadToEndAsync();
            await proc.WaitForExitAsync(cancellationToken);
            var transcript = (await stdoutTask).Trim();
            var errOut = await stderrTask;

            if (proc.ExitCode != 0)
            {
                _logger.LogError("Whisper failed ({Code}): {Err}", proc.ExitCode, errOut);
                return StatusCode(500, new { error = "Transcription failed", details = errOut });
            }

            return Ok(new { transcript });
        }
        finally
        {
            try { if (System.IO.File.Exists(tempPath)) System.IO.File.Delete(tempPath); } catch { /* ignore */ }
        }
    }
}

public class ChatMessage
{
    public string Role { get; set; } = "user";
    public string Content { get; set; } = string.Empty;
}

public class ChatRequest
{
    public List<ChatMessage> Messages { get; set; } = new();
    public string? Model { get; set; }
}

public class ChatResponse
{
    public string Reply { get; set; } = string.Empty;
    public string Model { get; set; } = string.Empty;
}

public class TtsRequest
{
    public string Text { get; set; } = string.Empty;
    public string? Voice { get; set; }
    public string? Rate { get; set; }
}

internal class OllamaChatRequest
{
    [JsonPropertyName("model")]
    public string Model { get; set; } = string.Empty;

    [JsonPropertyName("messages")]
    public List<OllamaMessage> Messages { get; set; } = new();

    [JsonPropertyName("stream")]
    public bool Stream { get; set; }
}

internal class OllamaMessage
{
    [JsonPropertyName("role")]
    public string Role { get; set; } = "user";

    [JsonPropertyName("content")]
    public string Content { get; set; } = string.Empty;
}

internal class OllamaChatResponse
{
    [JsonPropertyName("model")]
    public string? Model { get; set; }

    [JsonPropertyName("message")]
    public OllamaMessage? Message { get; set; }

    [JsonPropertyName("done")]
    public bool Done { get; set; }
}
