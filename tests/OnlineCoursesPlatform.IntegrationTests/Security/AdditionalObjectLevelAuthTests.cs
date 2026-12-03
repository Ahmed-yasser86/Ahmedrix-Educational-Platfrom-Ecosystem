using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class AdditionalObjectLevelAuthTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly CustomWebApplicationFactory _factory;

    public AdditionalObjectLevelAuthTests(CustomWebApplicationFactory factory)
    {
        _factory = factory;
    }

    private WebApplicationFactory<Program> CreateAuthFactory()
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
        });
    }

    private HttpClient CreateAnonymousClient(WebApplicationFactory<Program> factory)
    {
        return factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });
    }

    private HttpClient CreateAuthenticatedClient(WebApplicationFactory<Program> factory, string userId, string? role = null, string? email = null)
    {
        var client = CreateAnonymousClient(factory);
        client.DefaultRequestHeaders.Add("X-Test-UserId", userId);
        if (!string.IsNullOrWhiteSpace(role))
            client.DefaultRequestHeaders.Add("X-Test-Role", role);
        client.DefaultRequestHeaders.Add("X-Test-Email", email ?? $"{userId}@test.local");
        return client;
    }

    private static async Task SeedAsync(WebApplicationFactory<Program> factory, Action<ApplicationDbContext> seed)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        seed(db);
        await db.SaveChangesAsync();
    }

    private static async Task<string> SeedUserAsync(WebApplicationFactory<Program> factory, string suffix)
    {
        var userId = $"user-{suffix}-{Guid.NewGuid():N}";
        await SeedAsync(factory, db =>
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
    public async Task LiveStudentWatch_Anonymous_ShouldBeBlocked()
    {
        using var factory = CreateAuthFactory();
        var client = CreateAnonymousClient(factory);
        var response = await client.GetAsync("/LiveStudent/Watch?key=test-key");
        AssertBlocked(response, "/LiveStudent/Watch");
    }

    [Fact]
    public async Task LiveStudentWatch_UnenrolledUser_ShouldBeForbidden()
    {
        using var factory = CreateAuthFactory();
        var userId = await SeedUserAsync(factory, "watch-unenrolled");
        var streamKey = $"live-key-{Guid.NewGuid():N}";
        await SeedAsync(factory, db =>
        {
            var instructor = new Instructor { Name = "I", Email = $"i-{Guid.NewGuid():N}@test.local", Description = "d", ProfileImagePath = "p" };
            db.Instructors.Add(instructor);
            db.SaveChanges();

            var cat = new Category { Title = "C", Description = "D", ThumbnailImagePath = "t", InstructorId = instructor.Id };
            db.Categories.Add(cat);
            db.SaveChanges();

            db.LiveSessions.Add(new LiveSession
            {
                Title = "S",
                StreamKey = streamKey,
                CategoryId = cat.Id,
                InstructorId = instructor.Id,
                IsActive = true,
                IsDeleted = false,
                StartTime = DateTime.UtcNow
            });
        });

        var client = CreateAuthenticatedClient(factory, userId);
        var response = await client.GetAsync($"/LiveStudent/Watch?key={Uri.EscapeDataString(streamKey)}");
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task SaveRoom_NonOwnerAuthenticatedUser_ShouldBeForbidden()
    {
        using var factory = CreateAuthFactory();
        var ownerId = await SeedUserAsync(factory, "room-owner");
        var otherId = await SeedUserAsync(factory, "room-other");
        var roomUrl = $"http://localhost:8448/#{Guid.NewGuid():N}";

        await SeedAsync(factory, db =>
        {
            var instructor = new Instructor { Name = "I2", Email = $"i2-{Guid.NewGuid():N}@test.local", Description = "d", ProfileImagePath = "p" };
            db.Instructors.Add(instructor);
            db.SaveChanges();

            db.Appointments.Add(new Appointment
            {
                StudentId = ownerId,
                InstructorId = instructor.Id,
                AppointmentDate = DateTime.UtcNow.AddMinutes(5),
                Status = "Pending",
                RoomUrl = roomUrl,
                CreatedAt = DateTime.UtcNow
            });
        });

        var client = CreateAuthenticatedClient(factory, otherId);
        var payload = new StringContent(
            JsonSerializer.Serialize(new { roomUrl }),
            Encoding.UTF8,
            "application/json");

        var response = await client.PostAsync("/api/VedioCallConnectionLayer/save-room", payload);
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }
}
