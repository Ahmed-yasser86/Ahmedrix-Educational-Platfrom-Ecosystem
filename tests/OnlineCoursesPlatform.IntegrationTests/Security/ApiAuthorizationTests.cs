using System.Net;
using System.Text;
using System.Text.Json;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class ApiAuthorizationTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client;

    public ApiAuthorizationTests(CustomWebApplicationFactory factory)
    {
        _client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });
    }

    [Fact]
    public async Task EmailsEndpoint_AnonymousUser_ShouldNotBeAllowed()
    {
        var payload = new StringContent(
            JsonSerializer.Serialize(new { to = "test@example.com", subject = "x", body = "x" }),
            Encoding.UTF8,
            "application/json");

        var response = await _client.PostAsync("/api/Emails", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found,
            $"Expected 401/403/redirect for anonymous POST /api/Emails, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task ChatSyncEndpoint_AnonymousUser_ShouldNotBeAllowed()
    {
        var payload = new StringContent(
            JsonSerializer.Serialize(new[]
            {
                new { senderId = "u1", roomId = 1, content = "hi", timestamp = DateTime.UtcNow }
            }),
            Encoding.UTF8,
            "application/json");

        var response = await _client.PostAsync("/api/ChatSync/sync", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found,
            $"Expected 401/403/redirect for anonymous POST /api/ChatSync/sync, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task SaveRoomEndpoint_AnonymousUser_ShouldNotBeAllowed()
    {
        var payload = new StringContent(
            JsonSerializer.Serialize(new { roomUrl = "http://localhost/test#123" }),
            Encoding.UTF8,
            "application/json");

        var response = await _client.PostAsync("/api/VedioCallConnectionLayer/save-room", payload);

        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found,
            $"Expected 401/403/redirect for anonymous POST /api/VedioCallConnectionLayer/save-room, got {(int)response.StatusCode} {response.StatusCode}");
    }
}