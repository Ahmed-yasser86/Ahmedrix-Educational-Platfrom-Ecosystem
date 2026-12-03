using System.Net;
using System.Net.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Moq;
using Moq.Protected;
using OnlineCoursesPlatform.Services;
using Xunit;

namespace OnlineCoursesPlatform.UnitTests;

public class MediaServiceMultiNodeTests
{
    [Fact]
    public async Task GetActiveStreamKeysAsync_AggregatesKeysAcrossNodes_AndSkipsFailures()
    {
        var handler = new Mock<HttpMessageHandler>();
        var responses = new Queue<HttpResponseMessage>(new[]
        {
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"data\":{\"token\":\"t1\"}}") },
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"data\":{\"streams\":[{\"name\":\"s1\"},{\"name\":\"s2\"}]}}") },
            new HttpResponseMessage(HttpStatusCode.InternalServerError),
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"data\":{\"token\":\"t3\"}}") },
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("{\"data\":{\"streams\":[{\"name\":\"s2\"},{\"name\":\"s3\"}]}}") },
        });

        handler.Protected()
            .Setup<Task<HttpResponseMessage>>("SendAsync", ItExpr.IsAny<HttpRequestMessage>(), ItExpr.IsAny<CancellationToken>())
            .ReturnsAsync(() => responses.Count > 0 ? responses.Dequeue() : new HttpResponseMessage(HttpStatusCode.NotFound));

        var http = new HttpClient(handler.Object);
        var factory = new Mock<IHttpClientFactory>();
        factory.Setup(f => f.CreateClient(It.IsAny<string>())).Returns(http);

        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["MediaServer:Nodes:0"] = "http://n1:8001",
            ["MediaServer:Nodes:1"] = "http://n2:8002",
            ["MediaServer:Nodes:2"] = "http://n3:8003",
            ["MediaServer:Username"] = "admin",
            ["MediaServer:Password"] = "pass",
        }).Build();

        var svc = new MediaService(http, factory.Object, config, NullLogger<MediaService>.Instance);
        var keys = await svc.GetActiveStreamKeysAsync();

        Assert.NotNull(keys);
        Assert.Equal(new[] { "s1", "s2", "s3" }, keys.OrderBy(x => x).ToArray());
    }
}

