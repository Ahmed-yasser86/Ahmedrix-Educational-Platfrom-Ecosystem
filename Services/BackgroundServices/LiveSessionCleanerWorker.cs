using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Services;

namespace OnlineCoursesPlatform.Services.BackgroundServices
{
    public class LiveSessionCleanerWorker : BackgroundService
    {
        private readonly IServiceProvider _serviceProvider;
        private readonly ILogger<LiveSessionCleanerWorker> _logger;

        public LiveSessionCleanerWorker(IServiceProvider serviceProvider, ILogger<LiveSessionCleanerWorker> logger)
        {
            _serviceProvider = serviceProvider;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                try
                {
                    _logger.LogInformation("Cleaning ghost sessions at: {time}", DateTimeOffset.UtcNow);

                    using var scope = _serviceProvider.CreateScope();
                    var mediaService = scope.ServiceProvider.GetRequiredService<MediaService>();
                    var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

                    var realActiveKeys = await mediaService.GetActiveStreamKeysAsync();
                    if (realActiveKeys == null)
                    {
                        _logger.LogWarning("Skipping ghost session cleanup because the active stream list is unavailable.");
                    }
                    else
                    {
                        var dbActiveSessions = await db.LiveSessions
                            .Where(s => s.IsActive && !s.IsDeleted)
                            .ToListAsync(stoppingToken);

                        var activeKeySet = new HashSet<string>(realActiveKeys, StringComparer.OrdinalIgnoreCase);
                        var hasChanges = false;

                        var graceCutoff = DateTime.UtcNow.AddSeconds(-90);
                        foreach (var session in dbActiveSessions)
                        {
                            if (session.StartTime > graceCutoff)
                            {
                                continue;
                            }

                            if (!activeKeySet.Contains(session.StreamKey))
                            {
                                session.IsActive = false;
                                session.EndTime = DateTime.UtcNow;
                                hasChanges = true;
                                _logger.LogWarning("Session {StreamKey} was ghosted and has been closed.", session.StreamKey);
                            }
                        }

                        if (hasChanges)
                        {
                            await db.SaveChangesAsync(stoppingToken);
                        }
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "An error occurred while cleaning ghost live sessions.");
                }

                try
                {
                    await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken);
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
            }
        }
    }
}
