using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Services;
using OnlineCoursesPlatform.Services.BackgroundServices;

namespace OnlineCoursesPlatform.UnitTests;

public class LiveSessionCleanerWorkerTests
{
    private sealed class FakeMediaService : MediaService
    {
        private readonly Func<Task<List<string>?>> _getKeys;

        public FakeMediaService(Func<Task<List<string>?>> getKeys)
            : base(new HttpClient(new HttpClientHandler()), new FakeHttpClientFactory(), new ConfigurationBuilder().Build())
        {
            _getKeys = getKeys;
        }

        public override Task<List<string>?> GetActiveStreamKeysAsync() => _getKeys();
    }

    private sealed class FakeHttpClientFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new HttpClientHandler());
    }

    private static async Task<(ServiceProvider sp, SqliteConnection conn)> BuildServicesAsync(Func<Task<List<string>?>> getKeys)
    {
        var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        var services = new ServiceCollection();
        services.AddDbContext<ApplicationDbContext>(options => options.UseSqlite(connection));
        services.AddScoped<MediaService>(_ => new FakeMediaService(getKeys));
        services.AddLogging();
        var sp = services.BuildServiceProvider();

        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            await db.Database.EnsureCreatedAsync();
            await db.Database.ExecuteSqlRawAsync("PRAGMA foreign_keys = OFF;");
        }

        return (sp, connection);
    }

    [Fact]
    public async Task ExecuteAsync_WhenApiUnavailable_DoesNotCloseSessions()
    {
        var (sp, conn) = await BuildServicesAsync(() => Task.FromResult<List<string>?>(null));
        await using var _ = conn;
        using var __ = sp;

        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            db.LiveSessions.Add(new LiveSession { Title = "s1", StreamKey = "key1", IsActive = true, IsDeleted = false, InstructorId = 1, CategoryId = 1, StartTime = DateTime.UtcNow.AddMinutes(-5) });
            await db.SaveChangesAsync();
        }

        var worker = new LiveSessionCleanerWorker(sp, NullLogger<LiveSessionCleanerWorker>.Instance);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        await worker.StartAsync(cts.Token);
        await Task.Delay(800);
        await worker.StopAsync(CancellationToken.None);

        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var session = await db.LiveSessions.SingleAsync();
            Assert.True(session.IsActive);
            Assert.Null(session.EndTime);
        }
    }

    [Fact]
    public async Task ExecuteAsync_WhenApiReturnsEmptyList_ClosesActiveSessions()
    {
        var (sp, conn) = await BuildServicesAsync(() => Task.FromResult<List<string>?>(new List<string>()));
        await using var _ = conn;
        using var __ = sp;

        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            db.LiveSessions.Add(new LiveSession { Title = "s1", StreamKey = "key1", IsActive = true, IsDeleted = false, InstructorId = 1, CategoryId = 1, StartTime = DateTime.UtcNow.AddMinutes(-5) });
            await db.SaveChangesAsync();
        }

        var worker = new LiveSessionCleanerWorker(sp, NullLogger<LiveSessionCleanerWorker>.Instance);
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(2));
        await worker.StartAsync(cts.Token);
        await Task.Delay(800);
        await worker.StopAsync(CancellationToken.None);

        using (var scope = sp.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var session = await db.LiveSessions.SingleAsync();
            Assert.False(session.IsActive);
            Assert.NotNull(session.EndTime);
        }
    }
}
