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

public class EndpointAuthorizationGapsTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly CustomWebApplicationFactory _factory;

    public EndpointAuthorizationGapsTests(CustomWebApplicationFactory factory)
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

    private HttpClient CreateAuthenticatedClient(WebApplicationFactory<Program> factory, string userId, string? role = null)
    {
        var client = CreateAnonymousClient(factory);
        client.DefaultRequestHeaders.Add("X-Test-UserId", userId);
        client.DefaultRequestHeaders.Add("X-Test-Role", role ?? string.Empty);
        client.DefaultRequestHeaders.Add("X-Test-Email", $"{userId}@test.local");
        return client;
    }

    private static void AssertBlocked(HttpResponseMessage response, string path)
    {
        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found ||
            response.StatusCode == HttpStatusCode.BadRequest ||
            response.StatusCode == HttpStatusCode.NotFound ||
            response.StatusCode == HttpStatusCode.MethodNotAllowed,
            $"Expected blocked status for {path}, got {(int)response.StatusCode} {response.StatusCode}");
    }

    private static async Task<string> SeedUserAsync(WebApplicationFactory<Program> factory, string suffix)
    {
        var userId = $"user-{suffix}-{Guid.NewGuid():N}";
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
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
        await db.SaveChangesAsync();
        return userId;
    }

    [Fact]
    public async Task AdminStateChangingEndpoints_Anonymous_ShouldBeBlocked()
    {
        using var factory = CreateAuthFactory();
        var client = CreateAnonymousClient(factory);

        var form = new FormUrlEncodedContent(new Dictionary<string, string> { ["Title"] = "x" });
        var endpoints = new (string Method, string Path, HttpContent? Content)[]
        {
            ("POST", "/Admin/Category/Create", form),
            ("POST", "/Admin/AdminInstructors/Create", form),
            ("POST", "/Admin/UsersToCategory/SaveSelectedUsers", new FormUrlEncodedContent(new Dictionary<string, string> { ["CategoryId"] = "1" })),
            ("POST", "/Admin/Streams/EndStream", new FormUrlEncodedContent(new Dictionary<string, string> { ["streamKey"] = "k" })),
            ("POST", "/Admin/AdminAppointments/AdminDeleteConfirmed/1", new FormUrlEncodedContent(new Dictionary<string, string>())),
        };

        foreach (var (method, path, content) in endpoints)
        {
            var request = new HttpRequestMessage(new HttpMethod(method), path) { Content = content };
            var response = await client.SendAsync(request);
            AssertBlocked(response, $"anonymous {method} {path}");
        }
    }

    [Fact]
    public async Task AdminEndpoints_NonAdminAuthenticated_ShouldBeForbiddenOrBlocked()
    {
        using var factory = CreateAuthFactory();
        var userId = await SeedUserAsync(factory, "nonadmin");
        var client = CreateAuthenticatedClient(factory, userId, role: "User");

        var response = await client.GetAsync("/Admin/Category/Index");
        Assert.True(
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Unauthorized,
            $"Expected blocked for non-admin GET /Admin/Category/Index, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task EmailsApi_AuthenticatedNonAdmin_ShouldBeForbidden()
    {
        using var factory = CreateAuthFactory();
        var userId = await SeedUserAsync(factory, "mail-nonadmin");
        var client = CreateAuthenticatedClient(factory, userId, role: "User");

        var payload = new StringContent(
            JsonSerializer.Serialize(new { to = "test@example.com", subject = "x", body = "x" }),
            Encoding.UTF8,
            "application/json");

        var response = await client.PostAsync("/api/Emails", payload);
        Assert.True(
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Redirect,
            $"Expected 401/403 for non-admin POST /api/Emails, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task ChatRoom_UnenrolledUser_ShouldBeForbidden()
    {
        using var factory = CreateAuthFactory();
        var userId = await SeedUserAsync(factory, "chatroom-unenrolled");

        int catId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var cat = new Category { Title = $"ChatCat-{Guid.NewGuid():N}", Description = "d", ThumbnailImagePath = "t" };
            db.Categories.Add(cat);
            await db.SaveChangesAsync();
            catId = cat.Id;
        }

        var client = CreateAuthenticatedClient(factory, userId, role: "User");
        var response = await client.GetAsync($"/Chat/Room/{catId}");
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    [Fact]
    public async Task AppointmentCancel_NonOwnerNonAdmin_ShouldBeBlocked()
    {
        using var factory = CreateAuthFactory();
        var ownerId = await SeedUserAsync(factory, "appt-cancel-owner");
        var otherId = await SeedUserAsync(factory, "appt-cancel-other");

        int apptId;
        using (var scope = factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var instructor = new Instructor { Name = "I", Email = $"i-{Guid.NewGuid():N}@test.local", Description = "d", ProfileImagePath = "p" };
            db.Instructors.Add(instructor);
            await db.SaveChangesAsync();
            var appt = new Appointment
            {
                StudentId = ownerId,
                InstructorId = instructor.Id,
                AppointmentDate = DateTime.UtcNow.AddDays(1),
                Status = "Pending",
                RoomUrl = "http://localhost/test#cancel",
                CreatedAt = DateTime.UtcNow
            };
            db.Appointments.Add(appt);
            await db.SaveChangesAsync();
            apptId = appt.Id;
        }

        var client = CreateAuthenticatedClient(factory, otherId, role: "User");
        var response = await client.PostAsync($"/Appointment/Cancel/{apptId}", new StringContent(string.Empty));
        Assert.True(
            response.StatusCode == HttpStatusCode.BadRequest ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.NotFound ||
            response.StatusCode == HttpStatusCode.Redirect,
            $"Expected blocked for non-owner appointment cancel, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Fact]
    public async Task AdditionalAdminEndpoints_Anonymous_ShouldBeBlocked()
    {
        using var factory = CreateAuthFactory();
        var client = CreateAnonymousClient(factory);
        var paths = new[]
        {
            "/Admin/UsersToCategory/GetUsersForCategory?categoryId=1",
            "/Admin/Streams/Create",
            "/Admin/Streams/GetCategoriesByInstructor?instructorId=1",
            "/Admin/AdminInstructors/Create",
            "/Admin/AdminAppointments/AdminEdit/1",
            "/Admin/AdminAppointments/AdminDelete/1",
            "/Instructors/Index",
            "/api/VedioCallConnectionLayer/Details/1"
        };

        foreach (var path in paths)
        {
            var response = await client.GetAsync(path);
            AssertBlocked(response, $"anonymous GET {path}");
        }
    }
}
