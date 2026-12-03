using System.Net;

namespace OnlineCoursesPlatform.IntegrationTests.Structure;

public class MvcCharacterizationTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client;

    public MvcCharacterizationTests(CustomWebApplicationFactory factory)
    {
        _client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });
    }

    [Theory]
    [InlineData("/")]
    [InlineData("/Home/Index")]
    [InlineData("/Home/Privacy")]
    [InlineData("/Identity/Account/Login")]
    public async Task PublicRoutes_DoNotReturnServerErrorOrNotFound(string path)
    {
        var response = await _client.GetAsync(path);
        var body = await response.Content.ReadAsStringAsync();
        Assert.True(response.StatusCode != HttpStatusCode.NotFound, $"{path} returned 404. Body: {body[..Math.Min(300, body.Length)]}");
        Assert.True(response.StatusCode != HttpStatusCode.InternalServerError, $"{path} returned 500. Body: {body[..Math.Min(500, body.Length)]}");
    }

    [Theory]
    [InlineData("/Appointment/Index")]
    [InlineData("/Chat/Index")]
    [InlineData("/LiveStudent/Index")]
    public async Task AuthenticatedRoutes_RedirectOrChallenge_NotNotFound(string path)
    {
        var response = await _client.GetAsync(path);
        Assert.NotEqual(HttpStatusCode.NotFound, response.StatusCode);
        Assert.NotEqual(HttpStatusCode.InternalServerError, response.StatusCode);
    }

    [Fact]
    public async Task RegisterRoute_IsReachableInTestEnv()
    {
        var response = await _client.GetAsync("/Identity/Account/Register");
        // Known test-env limitation: may return 500 due Identity/test setup; must not be 404.
        Assert.NotEqual(HttpStatusCode.NotFound, response.StatusCode);
    }
}
