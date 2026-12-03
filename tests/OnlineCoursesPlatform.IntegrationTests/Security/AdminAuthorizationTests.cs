using System.Net;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class AdminAuthorizationTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client;

    public AdminAuthorizationTests(CustomWebApplicationFactory factory)
    {
        _client = factory.CreateClient(new Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false
        });
    }

    [Theory]
    [InlineData("/Admin/Category/Index")]
    [InlineData("/Admin/CategoryItems/Index")]
    [InlineData("/Admin/Content/Create?categoryId=1&categoryItemId=1")]
    [InlineData("/Admin/MediaType/Index")]
    [InlineData("/Admin/UsersToCategory/Index")]
    [InlineData("/Admin/AdminInstructors/Index")]
    [InlineData("/Admin/AdminAppointments/AdminIndex")]
    [InlineData("/Admin/Streams/Index")]
    public async Task AdminEndpoints_AnonymousUser_ShouldNotReturnSuccess(string path)
    {
        var response = await _client.GetAsync(path);

        Assert.True(
            response.StatusCode == HttpStatusCode.Unauthorized ||
            response.StatusCode == HttpStatusCode.Forbidden ||
            response.StatusCode == HttpStatusCode.Redirect ||
            response.StatusCode == HttpStatusCode.Found,
            $"Expected 401/403/redirect for anonymous access to {path}, got {(int)response.StatusCode} {response.StatusCode}");
    }
}