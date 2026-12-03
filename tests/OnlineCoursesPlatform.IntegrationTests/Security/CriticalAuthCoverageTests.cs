using System.Net;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class CriticalAuthCoverageTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly CustomWebApplicationFactory _factory;

    public CriticalAuthCoverageTests(CustomWebApplicationFactory factory)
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

    private static void AssertBlocked(HttpResponseMessage response, string path)
    {
        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found ||
            response.StatusCode == HttpStatusCode.NotFound,
            $"Expected blocked status for anonymous {path}, got {(int)response.StatusCode} {response.StatusCode}");
    }

    [Theory]
    [InlineData("/Chat")]
    [InlineData("/Chat/Room/1")]
    [InlineData("/Content?CategoryItemId=1")]
    [InlineData("/CategoriesToUser")]
    public async Task CriticalEndpoints_Anonymous_ShouldBeBlocked(string path)
    {
        var client = CreateAnonymousClient();
        var response = await client.GetAsync(path);
        AssertBlocked(response, path);
    }

    [Fact]
    public async Task AppointmentComplete_Anonymous_ShouldBeBlocked()
    {
        var client = CreateAnonymousClient();
        var response = await client.PostAsync("/Appointment/Complete/1", new StringContent(string.Empty));
        AssertBlocked(response, "/Appointment/Complete/1");
    }
}
