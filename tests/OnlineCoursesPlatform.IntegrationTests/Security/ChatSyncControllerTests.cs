using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class ChatSyncControllerTests : IClassFixture<ChatSyncControllerTests.ChatSyncFactory>
{
    private readonly HttpClient _client;
    private readonly HttpClient _unconfiguredClient;
    private readonly ChatSyncFactory _factory;

    public ChatSyncControllerTests(ChatSyncFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
        _unconfiguredClient = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["InternalApi:ChatSyncKey"] = ""
                });
            });
        }).CreateClient();
    }

    [Fact]
    public async Task Sync_ReturnsUnauthorized_WhenKeyMissingOrWrong()
    {
        var payload = new[]
        {
            new { senderId = "u1", roomId = 1, content = "hello", timestamp = "2026-01-01T00:00:00.000Z" }
        };

        var noHeader = await _client.PostAsJsonAsync("/api/ChatSync/sync", payload);
        Assert.Equal(HttpStatusCode.Unauthorized, noHeader.StatusCode);

        var wrong = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = JsonContent.Create(payload)
        };
        wrong.Headers.Add("X-Chat-Sync-Key", "wrong-key");
        var wrongResponse = await _client.SendAsync(wrong);
        Assert.Equal(HttpStatusCode.Unauthorized, wrongResponse.StatusCode);
    }

    [Fact]
    public async Task Sync_ReturnsUnauthorized_WhenServerKeyNotConfigured()
    {
        var payload = new[]
        {
            new { senderId = "u1", roomId = 1, content = "hello", timestamp = "2026-01-01T00:00:00.000Z" }
        };
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = JsonContent.Create(payload)
        };
        request.Headers.Add("X-Chat-Sync-Key", "any-key");
        var response = await _unconfiguredClient.SendAsync(request);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task Sync_AcceptsValidKey_AndReturnsContractShape()
    {
        int roomId;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var category = db.Categories.FirstOrDefault(c => c.Title == "ChatSync Test Category");
            if (category == null)
            {
                category = new Category
                {
                    Title = "ChatSync Test Category",
                    Description = "Test",
                    ThumbnailImagePath = "/img/test.png"
                };
                db.Categories.Add(category);
                db.SaveChanges();
            }
            roomId = category.Id;
        }

        var payload = new[]
        {
            new { senderId = "u1", roomId, content = "hello", timestamp = "2026-01-01T00:00:00.000Z" },
            new { senderId = "u2", roomId, content = "world", timestamp = "2026-01-01T00:00:01.000Z" }
        };

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = JsonContent.Create(payload)
        };
        request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");

        var response = await _client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Status: {(int)response.StatusCode} Body: {body}");
        using var doc = JsonDocument.Parse(body);
        Assert.Equal(2, doc.RootElement.GetProperty("count").GetInt32());
        Assert.Equal("Synced successfully", doc.RootElement.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Sync_ReturnsBadRequest_ForEmptyPayload()
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = JsonContent.Create(Array.Empty<object>())
        };
        request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");

        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Sync_AcceptsStringNumericRoomId()
    {
        int roomId;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var category = db.Categories.FirstOrDefault(c => c.Title == "ChatSync StringRoomId Category");
            if (category == null)
            {
                category = new Category
                {
                    Title = "ChatSync StringRoomId Category",
                    Description = "Test",
                    ThumbnailImagePath = "/img/test.png"
                };
                db.Categories.Add(category);
                db.SaveChanges();
            }
            roomId = category.Id;
        }

        var payload = $$"""
        [
          {
            "senderId": "u1",
            "roomId": "{{roomId}}",
            "content": "hello",
            "timestamp": "2026-01-01T00:00:00.000Z"
          }
        ]
        """;

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");

        var response = await _client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();

        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Status: {(int)response.StatusCode} Body: {body}");
        using var doc = JsonDocument.Parse(body);
        Assert.Equal(1, doc.RootElement.GetProperty("count").GetInt32());
    }

    [Fact]
    public async Task Sync_ReturnsBadRequest_ForInvalidRoomId()
    {
        var payload = """
        [
          {
            "senderId": "u1",
            "roomId": "not-a-room",
            "content": "hello",
            "timestamp": "2026-01-01T00:00:00.000Z"
          }
        ]
        """;

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");

        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Sync_WritesOutboxRow_ForAcceptedMessage()
    {
        int roomId;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var category = new Category
            {
                Title = "ChatSync Outbox Category",
                Description = "Test",
                ThumbnailImagePath = "/img/test.png"
            };
            db.Categories.Add(category);
            db.SaveChanges();
            roomId = category.Id;
        }

        var payload = new[]
        {
            new { senderId = "outbox-u1", roomId, content = "outbox hello", timestamp = "2026-01-02T00:00:00.000Z" }
        };

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = JsonContent.Create(payload)
        };
        request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");

        var response = await _client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Status: {(int)response.StatusCode} Body: {body}");

        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var outbox = db.ChatOutboxMessages.Single(m => m.UserId == "outbox-u1" && m.CategoryId == roomId && m.Content == "outbox hello");
            Assert.Equal(ChatOutboxStatus.Pending, outbox.Status);
            Assert.False(string.IsNullOrWhiteSpace(outbox.IdempotencyKey));
            Assert.Equal(0, outbox.Attempts);
            Assert.False(string.IsNullOrWhiteSpace(outbox.PayloadJson));

            var message = db.ChatMessages.Single(m => m.UserId == "outbox-u1" && m.CategoryId == roomId && m.Content == "outbox hello");
            Assert.Equal(message.SyncDedupeKey, outbox.IdempotencyKey);
        }
    }

    [Fact]
    public async Task Sync_DoesNotDuplicateOutbox_WhenSameMessageSyncedAgain()
    {
        int roomId;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var category = new Category
            {
                Title = "ChatSync Outbox Dedupe Category",
                Description = "Test",
                ThumbnailImagePath = "/img/test.png"
            };
            db.Categories.Add(category);
            db.SaveChanges();
            roomId = category.Id;
        }

        var payload = new[]
        {
            new { senderId = "outbox-u2", roomId, content = "dedupe outbox", timestamp = "2026-01-03T00:00:00.000Z" }
        };

        for (var i = 0; i < 2; i++)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
            {
                Content = JsonContent.Create(payload)
            };
            request.Headers.Add("X-Chat-Sync-Key", "test-sync-key");
            var response = await _client.SendAsync(request);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }

        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var outboxCount = db.ChatOutboxMessages.Count(m => m.UserId == "outbox-u2" && m.CategoryId == roomId && m.Content == "dedupe outbox");
            var messageCount = db.ChatMessages.Count(m => m.UserId == "outbox-u2" && m.CategoryId == roomId && m.Content == "dedupe outbox");
            Assert.Equal(1, outboxCount);
            Assert.Equal(1, messageCount);
        }
    }

    public class ChatSyncFactory : CustomWebApplicationFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["InternalApi:ChatSyncKey"] = "test-sync-key"
                });
            });
        }
    }
}
