using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Workers
{
    public class ChatOutboxProcessorWorker : BackgroundService
    {
        private readonly IServiceProvider _serviceProvider;
        private readonly ILogger<ChatOutboxProcessorWorker> _logger;
        private readonly TimeSpan _pollInterval = TimeSpan.FromSeconds(5);
        private readonly TimeSpan _errorBackoff = TimeSpan.FromSeconds(15);
        private const int BatchSize = 50;

        public ChatOutboxProcessorWorker(IServiceProvider serviceProvider, ILogger<ChatOutboxProcessorWorker> logger)
        {
            _serviceProvider = serviceProvider;
            _logger = logger;
        }

        protected override async Task ExecuteAsync(CancellationToken stoppingToken)
        {
            while (!stoppingToken.IsCancellationRequested)
            {
                var delay = _pollInterval;
                try
                {
                    var processed = await ProcessBatchAsync(stoppingToken);
                    if (processed > 0)
                    {
                        delay = TimeSpan.Zero;
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    break;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error while processing chat outbox messages.");
                    delay = _errorBackoff;
                }

                if (delay > TimeSpan.Zero)
                {
                    try
                    {
                        await Task.Delay(delay, stoppingToken);
                    }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                    {
                        break;
                    }
                }
            }
        }

        private async Task<int> ProcessBatchAsync(CancellationToken stoppingToken)
        {
            using var scope = _serviceProvider.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            var messages = await db.ChatOutboxMessages
                .Where(m => m.Status == ChatOutboxStatus.Pending)
                .OrderBy(m => m.CreatedAt)
                .ThenBy(m => m.Id)
                .Take(BatchSize)
                .ToListAsync(stoppingToken);

            if (messages.Count == 0)
            {
                return 0;
            }

            var now = DateTime.UtcNow;
            foreach (var message in messages)
            {
                try
                {
                    _logger.LogInformation("Processing chat outbox message {IdempotencyKey} for category {CategoryId}.",
                        message.IdempotencyKey, message.CategoryId);

                    message.Status = ChatOutboxStatus.Processed;
                    message.ProcessedAt = now;
                    message.Attempts += 1;
                    message.LastError = null;
                }
                catch (Exception ex)
                {
                    message.Status = ChatOutboxStatus.Failed;
                    message.Attempts += 1;
                    message.LastError = ex.Message;
                    _logger.LogError(ex, "Failed to process chat outbox message {IdempotencyKey}.", message.IdempotencyKey);
                }
            }

            await db.SaveChangesAsync(stoppingToken);
            return messages.Count;
        }
    }
}
