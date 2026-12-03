using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class ControllerAuthorizationSecurityTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly CustomWebApplicationFactory _factory;

    public ControllerAuthorizationSecurityTests(CustomWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private HttpClient CreateAnonymousClient()
    {
        return _factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.AddAuthentication(TestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
                services.PostConfigure<AuthenticationOptions>(options =>
                {
                    options.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
                    options.DefaultChallengeScheme = TestAuthHandler.SchemeName;
                });
            });
        }).CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
    }

    private HttpClient CreateAuthenticatedClient(string userId, string? role = null, string? email = null)
    {
        var client = CreateAnonymousClient();
        client.DefaultRequestHeaders.Add("X-Test-UserId", userId);
        if (!string.IsNullOrWhiteSpace(role))
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
        client.DefaultRequestHeaders.Add("X-Test-Email", email ?? $"{userId}@test.local");
        return client;
    }

    private async Task SeedAsync(Action<ApplicationDbContext> seed)
    {
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        seed(db);
        await db.SaveChangesAsync();
    }

    private async Task<string> SeedUserAsync(string suffix)
    {
        var userId = $"user-{suffix}-{Guid.NewGuid():N}";
        await SeedAsync(db =>
        {
            if (!db.Users.Any(u => u.Id == userId))
            {
                db.Users.Add(new ApplicationUser
                {
                    Id = userId,
                    UserName = $"{userId}@test.local",
                    NormalizedUserName = $"{userId}@TEST.LOCAL",
                    Email = $"{userId}@test.local",
                    NormalizedEmail = $"{userId}@TEST.LOCAL",
                    FirstName = "Test",
                    LastName = "User",
                    Address1 = "A",
                    Address2 = "B",
                    PostCode = "0000",
                    SecurityStamp = Guid.NewGuid().ToString()
                });
            }
        });
        return userId;
    }

    private async Task<(int CategoryId, int CategoryItemId, int ContentId)> SeedCourseAsync(string suffix, bool enrollUserId = false, string? userId = null)
    {
        int catId = 0, itemId = 0, contentId = 0;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var mediaType = await db.MediaTypes.FirstOrDefaultAsync();
            if (mediaType == null)
            {
                mediaType = new MediaType { Title = "Video", ImagePath = "/img.png" };
                db.MediaTypes.Add(mediaType);
                await db.SaveChangesAsync();
            }

            var cat = new Category
            {
                Title = $"Cat-{suffix}-{Guid.NewGuid():N}",
                Description = "d",
                ThumbnailImagePath = "/img.png",
                InstructorId = 1
            };
            db.Categories.Add(cat);
            await db.SaveChangesAsync();
            catId = cat.Id;

            var item = new CategoryItem
            {
                Title = $"Item-{suffix}-{Guid.NewGuid():N}",
                Description = "d",
                DateTimeItemAdded = DateTime.UtcNow,
                CategoryId = catId,
                MediaTypeId = mediaType.Id
            };
            db.CategoryItems.Add(item);
            await db.SaveChangesAsync();
            itemId = item.Id;

            var content = new Content
            {
                Title = $"Content-{suffix}-{Guid.NewGuid():N}",
                HTMLContent = "<p>x</p>",
                VideoLink = "v",
                CatItemId = itemId
            };
            db.Contents.Add(content);
            await db.SaveChangesAsync();
            contentId = content.Id;

            if (enrollUserId && !string.IsNullOrWhiteSpace(userId))
            {
                db.UserCategories.Add(new UserCategory { UserId = userId, CategoryId = catId });
                await db.SaveChangesAsync();
            }
        }

        return (catId, itemId, contentId);
    }

    private static void AssertBlocked(HttpResponseMessage response, string path)
    {
        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found ||
            response.StatusCode == HttpStatusCode.NotFound,
            $"Expected blocked status for {path}, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task ContentIndex_Anonymous_ShouldBeBlocked()
    {
        var (_, itemId, _) = await SeedCourseAsync("anon-content");
        var client = CreateAnonymousClient();
        var response = await client.GetAsync($"/Content/Index?CategoryItemId={itemId}");
        AssertBlocked(response, "/Content/Index");
    }

    [Fact]
    public async Task ContentIndex_UnenrolledUser_ShouldBeBlocked()
    {
        var userId = await SeedUserAsync("unenrolled-content");
        var (_, itemId, _) = await SeedCourseAsync("unenrolled-content");
        var client = CreateAuthenticatedClient(userId);
        var response = await client.GetAsync($"/Content/Index?CategoryItemId={itemId}");
        Assert.True(
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.NotFound ||
            response.StatusCode == HttpStatusCode.Redirect,
            $"Expected forbidden/notfound for unenrolled content access, got {(int)response.StatusCode}");
    }

    [Fact]
    public async Task ChatEndpoints_Anonymous_ShouldBeBlocked()
    {
        var client = CreateAnonymousClient();
        foreach (var path in new[] { "/Chat/Index", "/Chat/history/1", "/Chat/Room/1" })
        {
            var response = await client.GetAsync(path);
            AssertBlocked(response, path);
        }
    }

    [Fact]
    public async Task ChatHistory_UnenrolledUser_ShouldBeBlocked()
    {
        var userId = await SeedUserAsync("unenrolled-chat");
        var (catId, _, _) = await SeedCourseAsync("unenrolled-chat");
        var client = CreateAuthenticatedClient(userId);
        var response = await client.GetAsync($"/Chat/history/{catId}");
        Assert.True(
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.NotFound ||
            response.StatusCode == HttpStatusCode.Unauthorized,
            $"Expected blocked for unenrolled chat history, got {(int)response.StatusCode}");
    }

    [Fact]
    public async Task AppointmentEndpoints_Anonymous_ShouldBeBlocked()
    {
        var client = CreateAnonymousClient();
        var getPaths = new[] { "/Appointment/Index" };
        foreach (var path in getPaths)
        {
            var response = await client.GetAsync(path);
            AssertBlocked(response, path);
        }

        var postPaths = new[] { "/Appointment/Complete/1", "/Appointment/Cancel/1" };
        foreach (var path in postPaths)
        {
            var response = await client.PostAsync(path, new StringContent(string.Empty));
            AssertBlocked(response, path);
        }
    }

    [Fact]
    public async Task AppointmentComplete_NonOwnerNonAdmin_ShouldBeBlocked()
    {
        var ownerId = await SeedUserAsync("appt-owner");
        var otherId = await SeedUserAsync("appt-other");
        var apptId = 800000 + Random.Shared.Next(1, 100000);
        await SeedAsync(db =>
        {
            db.Appointments.Add(new Appointment
            {
                Id = apptId,
                StudentId = ownerId,
                InstructorId = 1,
                AppointmentDate = DateTime.UtcNow.AddDays(1),
                Status = "Pending",
                RoomUrl = "http://localhost/test#1",
                CreatedAt = DateTime.UtcNow
            });
        });

        var client = CreateAuthenticatedClient(otherId);
        var response = await client.PostAsync($"/Appointment/Complete/{apptId}", new StringContent(string.Empty));
        Assert.True(
            response.StatusCode == HttpStatusCode.BadRequest ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.NotFound ||
            response.StatusCode == HttpStatusCode.Redirect,
            $"Expected blocked for non-owner appointment complete, got {(int)response.StatusCode}");
    }

    [Fact]
    public async Task CategoriesToUser_Anonymous_ShouldBeBlocked()
    {
        var client = CreateAnonymousClient();
        var get = await client.GetAsync("/CategoriesToUser/Index");
        AssertBlocked(get, "GET /CategoriesToUser/Index");

        var post = await client.PostAsync("/CategoriesToUser/Index", new FormUrlEncodedContent(new Dictionary<string, string>()));
        AssertBlocked(post, "POST /CategoriesToUser/Index");
    }

    [Fact]
    public async Task LiveStudent_Anonymous_ShouldBeBlocked()
    {
        var client = CreateAnonymousClient();
        var response = await client.GetAsync("/LiveStudent/Index");
        AssertBlocked(response, "/LiveStudent/Index");
    }
}
