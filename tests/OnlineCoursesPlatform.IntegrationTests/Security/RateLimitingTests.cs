using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Mvc.Testing;

namespace OnlineCoursesPlatform.IntegrationTests.Security;

public class RateLimitingTests : IClassFixture<CustomWebApplicationFactory>
{
    private readonly HttpClient _client;
    private readonly CustomWebApplicationFactory _factory;

    public RateLimitingTests(CustomWebApplicationFactory factory)
    {
        _factory = factory;
        _client = factory.CreateClient(new WebApplicationFactoryClientOptions
        {
            AllowAutoRedirect = false,
            HandleCookies = true
        });
    }

    [Fact]
    public async Task NewsletterSubscribe_IsRateLimited()
    {
        var page = await _client.GetAsync("/");
        var html = await page.Content.ReadAsStringAsync();
        var tokenMatch = Regex.Match(html, "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"");
        var token = tokenMatch.Success ? tokenMatch.Groups[1].Value : string.Empty;

        HttpStatusCode last = HttpStatusCode.OK;
        for (var i = 0; i < 40; i++)
        {
            using var content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["email"] = $"rl{i}@example.com",
                ["__RequestVerificationToken"] = token
            });
            var resp = await _client.PostAsync("/Newsletter/Subscribe", content);
            last = resp.StatusCode;
            if (last == HttpStatusCode.TooManyRequests) break;
        }

        Assert.Equal(HttpStatusCode.TooManyRequests, last);
    }
}
