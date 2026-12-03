using System.Net.Http.Headers;
using System.Text;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using OnlineCoursesPlatform.Models.Dto;

namespace OnlineCoursesPlatform.Services;

public class MediaService
{
    private readonly HttpClient _httpClient;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IConfiguration _configuration;
    private readonly ILogger<MediaService> _logger;
    private readonly string _apiUrl;
    private readonly string _username;
    private readonly string _password;

    public MediaService(HttpClient httpClient, IHttpClientFactory httpClientFactory, IConfiguration configuration, ILogger<MediaService>? logger = null)
    {
        _httpClient = httpClient;
        _httpClientFactory = httpClientFactory;
        _configuration = configuration;
        _logger = logger ?? NullLogger<MediaService>.Instance;
        _apiUrl = _configuration["MediaServer:ApiUrl"] ?? "http://video-lb:20000";
        _username = _configuration["MediaServer:Username"] ?? "admin";
        _password = _configuration["MediaServer:Password"] ?? "";
    }

    public virtual async Task<List<string>?> GetActiveStreamKeysAsync()
    {
        var nodeUrls = GetConfiguredNodeUrls();
        if (nodeUrls.Count == 0)
        {
            _logger.LogWarning("No media server nodes configured; skipping active stream query.");
            return null;
        }

        var allKeys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var anySuccess = false;

        foreach (var nodeUrl in nodeUrls)
        {
            try
            {
                var nodeKeys = await GetActiveStreamKeysFromNodeAsync(nodeUrl);
                if (nodeKeys == null)
                {
                    _logger.LogWarning("Failed to query active streams from media node {NodeUrl}; skipping node.", nodeUrl);
                    continue;
                }

                anySuccess = true;
                foreach (var key in nodeKeys)
                {
                    if (!string.IsNullOrWhiteSpace(key))
                    {
                        allKeys.Add(key);
                    }
                }
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Error querying active streams from media node {NodeUrl}; skipping node.", nodeUrl);
            }
        }

        if (!anySuccess)
        {
            _logger.LogWarning("Active stream list unavailable: all configured media nodes failed.");
            return null;
        }

        return allKeys.ToList();
    }

    public virtual async Task<List<string>?> GetActiveStreamKeysFromNodeAsync(string nodeUrl)
    {
        var client = _httpClientFactory.CreateClient();
        try
        {
            var loginRes = await client.PostAsJsonAsync($"{nodeUrl.TrimEnd('/')}/api/v1/login", new
            {
                username = _username,
                password = Md5Hex(_password)
            });

            if (!loginRes.IsSuccessStatusCode) return null;

            var loginData = await loginRes.Content.ReadFromJsonAsync<NmsResponse<LoginData>>();
            var token = loginData?.data?.token;
            if (string.IsNullOrWhiteSpace(token)) return null;

            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
            var streamsRes = await client.GetAsync($"{nodeUrl.TrimEnd('/')}/api/v1/streams");

            if (!streamsRes.IsSuccessStatusCode) return null;
            var result = await streamsRes.Content.ReadFromJsonAsync<NmsResponse<NmsDataContent>>();

            return result?.data?.streams?.Select(s => s.name).ToList() ?? new List<string>();
        }
        catch
        {
            return null;
        }
    }

    public IReadOnlyList<string> GetConfiguredNodeUrls()
    {
        var nodesSection = _configuration.GetSection("MediaServer:Nodes");
        var configuredNodes = nodesSection.GetChildren()
            .Select(child => child.Value)
            .Where(value => !string.IsNullOrWhiteSpace(value))
            .Select(value => value!.Trim().TrimEnd('/'))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        if (configuredNodes.Count > 0)
        {
            return configuredNodes;
        }

        var derivedNodes = DeriveKnownNodeUrls();
        if (derivedNodes.Count > 0)
        {
            return derivedNodes;
        }

        return new[] { _apiUrl.TrimEnd('/') };
    }

    private IReadOnlyList<string> DeriveKnownNodeUrls()
    {
        if (!Uri.TryCreate(_apiUrl, UriKind.Absolute, out var apiUri))
        {
            return Array.Empty<string>();
        }

        var host = apiUri.Host;
        var knownPorts = new[] { 8001, 8002, 8003 };

        if (host.Equals("video-lb", StringComparison.OrdinalIgnoreCase))
        {
            return knownPorts
                .Select((port, index) => $"{apiUri.Scheme}://nms-server{index + 1}:{port}")
                .ToList();
        }

        if (host.Equals("localhost", StringComparison.OrdinalIgnoreCase) || host.Equals("127.0.0.1", StringComparison.OrdinalIgnoreCase))
        {
            return knownPorts
                .Select(port => $"{apiUri.Scheme}://{host}:{port}")
                .ToList();
        }

        return Array.Empty<string>();
    }

    private async Task<string?> GetTokenAsync()
    {
        try
        {
            var loginData = new { username = _username, password = Md5Hex(_password) };
            var content = new StringContent(JsonSerializer.Serialize(loginData), Encoding.UTF8, "application/json");
            var response = await _httpClient.PostAsync($"{_apiUrl}/api/v1/login", content);
            if (!response.IsSuccessStatusCode) return null;

            var result = await response.Content.ReadAsStringAsync();
            using var doc = JsonDocument.Parse(result);
            if (doc.RootElement.TryGetProperty("data", out var data) &&
                data.TryGetProperty("token", out var token))
            {
                return token.GetString();
            }

            return null;
        }
        catch
        {
            return null;
        }
    }

    private static string Md5Hex(string value)
    {
        var bytes = MD5.HashData(Encoding.UTF8.GetBytes(value ?? string.Empty));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }

    public async Task<string> GetActiveStreamsAsync()
    {
        string? token = await GetTokenAsync();
        if (string.IsNullOrEmpty(token)) return "[]";

        var request = new HttpRequestMessage(HttpMethod.Get, $"{_apiUrl}/api/v1/streams");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var response = await _httpClient.SendAsync(request);
        if (!response.IsSuccessStatusCode) return "[]";
        return await response.Content.ReadAsStringAsync();
    }
}
