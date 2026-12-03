using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class ChatSyncContractTests : IClassFixture<ChatSyncContractTests.ChatSyncContractFactory>
{
    private readonly HttpClient _client;
    private readonly ChatSyncContractFactory _factory;

    public ChatSyncContractTests(ChatSyncContractFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient();
    }

    [Fact]
    public async Task Sync_Contract_AcceptsNodeCreateSyncPayloadShape()
    {
        int roomId;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var category = db.Categories.FirstOrDefault(c => c.Title == "ChatSync Contract Category");
            if (category == null)
            {
                category = new Category
                {
                    Title = "ChatSync Contract Category",
                    Description = "Contract test",
                    ThumbnailImagePath = "/img/test.png"
                };
                db.Categories.Add(category);
                db.SaveChanges();
            }
            roomId = category.Id;
        }

        // Matches Node createSyncPayload: senderId, roomId(number), content, timestamp(ISO string)
        var payload = """
        [
          {
            "senderId": "user-123",
            "roomId": ROOM_ID,
            "content": "hello from node",
            "timestamp": "2026-01-01T00:00:00.000Z"
          }
        ]
        """.Replace("ROOM_ID", roomId.ToString());

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = new StringContent(payload, Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-Chat-Sync-Key", "contract-test-key");

        var response = await _client.SendAsync(request);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode == HttpStatusCode.OK, $"Status: {(int)response.StatusCode} Body: {body}");

        using var doc = JsonDocument.Parse(body);
        Assert.Equal(JsonValueKind.Object, doc.RootElement.ValueKind);
        Assert.True(doc.RootElement.EnumerateObject().Count() >= 2);
        Assert.Equal(1, doc.RootElement.GetProperty("count").GetInt32());
        Assert.Equal("Synced successfully", doc.RootElement.GetProperty("message").GetString());
    }

    [Fact]
    public async Task Sync_Contract_RequiresExactConfiguredKeyHeader()
    {
        var payload = new[] { new { senderId = "u1", roomId = 1, content = "hello", timestamp = "2026-01-01T00:00:00.000Z" } };

        var missing = await _client.PostAsJsonAsync("/api/ChatSync/sync", payload);
        Assert.Equal(HttpStatusCode.Unauthorized, missing.StatusCode);

        var wrong = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync") { Content = JsonContent.Create(payload) };
        wrong.Headers.Add("X-Chat-Sync-Key", "contract-test-key-wrong");
        var wrongResp = await _client.SendAsync(wrong);
        Assert.Equal(HttpStatusCode.Unauthorized, wrongResp.StatusCode);

        var correct = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync") { Content = JsonContent.Create(payload) };
        correct.Headers.Add("X-Chat-Sync-Key", "contract-test-key");
        var correctResp = await _client.SendAsync(correct);
        Assert.NotEqual(HttpStatusCode.Unauthorized, correctResp.StatusCode);
    }

    [Fact]
    public async Task Sync_Contract_EmptyArray_ReturnsBadRequest()
    {
        var request = new HttpRequestMessage(HttpMethod.Post, "/api/ChatSync/sync")
        {
            Content = new StringContent("[]", Encoding.UTF8, "application/json")
        };
        request.Headers.Add("X-Chat-Sync-Key", "contract-test-key");

        var response = await _client.SendAsync(request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    public class ChatSyncContractFactory : CustomWebApplicationFactory
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            base.ConfigureWebHost(builder);
            builder.ConfigureAppConfiguration((_, config) =>
            {
                config.AddInMemoryCollection(new Dictionary<string, string?>
                {
                    ["InternalApi:ChatSyncKey"] = "contract-test-key"
                });
            });
        }
    }
}

