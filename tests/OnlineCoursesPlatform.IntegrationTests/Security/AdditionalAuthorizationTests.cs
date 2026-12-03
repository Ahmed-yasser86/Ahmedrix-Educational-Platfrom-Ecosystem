using System.Net;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class AdditionalAuthorizationTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client;

    public AdditionalAuthorizationTests(CustomWebApplicationFactory factory)
    {
        _client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });
    }

    [Fact]
    public async Task Instructors_Anonymous_ShouldBeBlocked()
    {
        var response = await _client.GetAsync("/Instructors/Index");
        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found,
            $"Expected blocked status, got {(int)response.StatusCode} {response.StatusCode}");
    }
}
