using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models.Dto;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace OnlineCoursesPlatform.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class ChatSyncController : ControllerBase
    {
        private readonly ApplicationDbContext _context;
        private readonly IConfiguration _configuration;
        private readonly ILogger<ChatSyncController> _logger;

        public ChatSyncController(ApplicationDbContext context, IConfiguration configuration, ILogger<ChatSyncController> logger)
        {
            _context = context;
            _configuration = configuration;
            _logger = logger;
        }

        [AllowAnonymous]
        [IgnoreAntiforgeryToken]
        [EnableRateLimiting("api-sensitive")]
        [HttpPost("sync")]
        public async Task<IActionResult> SyncMessages([FromBody] List<ChatMessageDto> messages)
        {
            var configuredKey = _configuration["InternalApi:ChatSyncKey"];
            var providedKey = Request.Headers["X-Chat-Sync-Key"].FirstOrDefault();

            if (string.IsNullOrWhiteSpace(configuredKey) || !string.Equals(configuredKey, providedKey, StringComparison.Ordinal))
            {
                return Unauthorized();
            }

            if (messages == null || !messages.Any())
                return BadRequest("No messages to sync.");

            var candidates = new List<(ChatMessage Message, ChatOutboxMessage Outbox, string Key)>();
            foreach (var m in messages)
            {
                if (!int.TryParse(m.RoomId, out var roomId) || roomId <= 0)
                {
                    _logger.LogWarning("Skipping chat sync message with invalid RoomId: {RoomId}", m.RoomId);
                    continue;
                }

                var ts = m.Timestamp;
                var key = ComputeSyncDedupeKey(m.SenderId, roomId, m.Content, ts);
                var message = new ChatMessage
                {
                    UserId = m.SenderId,
                    CategoryId = roomId,
                    Content = m.Content,
                    Timestamp = ts,
                    SyncDedupeKey = key
                };
                var outbox = new ChatOutboxMessage
                {
                    IdempotencyKey = key,
                    CategoryId = roomId,
                    UserId = m.SenderId,
                    Content = m.Content,
                    Timestamp = ts,
                    PayloadJson = JsonSerializer.Serialize(m),
                    Status = ChatOutboxStatus.Pending,
                    CreatedAt = DateTime.UtcNow,
                    Attempts = 0
                };
                candidates.Add((message, outbox, key));
            }

            if (candidates.Count == 0)
                return BadRequest("No valid messages to sync.");

            var candidateKeys = candidates.Select(c => c.Key).Distinct().ToList();
            var existingOutboxKeys = await _context.ChatOutboxMessages
                .Where(o => candidateKeys.Contains(o.IdempotencyKey))
                .Select(o => o.IdempotencyKey)
                .ToListAsync();

            var existingKeys = new HashSet<string>(existingOutboxKeys, StringComparer.Ordinal);
            var batchKeys = new HashSet<string>(StringComparer.Ordinal);
            var accepted = new List<(ChatMessage Message, ChatOutboxMessage Outbox)>();

            foreach (var c in candidates)
            {
                if (existingKeys.Contains(c.Key) || !batchKeys.Add(c.Key))
                {
                    continue;
                }
                accepted.Add((c.Message, c.Outbox));
            }

            var skipped = candidates.Count - accepted.Count;
            if (accepted.Count > 0)
            {
                await using var transaction = await _context.Database.BeginTransactionAsync();
                try
                {
                    await _context.ChatMessages.AddRangeAsync(accepted.Select(a => a.Message));
                    await _context.ChatOutboxMessages.AddRangeAsync(accepted.Select(a => a.Outbox));
                    await _context.SaveChangesAsync();
                    await transaction.CommitAsync();
                }
                catch (DbUpdateException ex)
                {
                    await transaction.RollbackAsync();
                    _logger.LogInformation(ex, "Chat sync idempotency conflict; treating as already synced.");
                    _context.ChangeTracker.Clear();
                    return Ok(new { count = 0, skipped = candidates.Count, message = "Synced idempotently" });
                }
            }

            return Ok(new { count = accepted.Count, skipped, message = "Synced successfully" });
        }

        private static string DedupeKey(string userId, int categoryId, string content, DateTime timestamp)
        {
            var ts = timestamp.ToUniversalTime().Ticks / TimeSpan.TicksPerSecond;
            return $"{userId}|{categoryId}|{ts}|{content}";
        }

        private static string ComputeSyncDedupeKey(string userId, int categoryId, string content, DateTime timestamp)
        {
            var raw = DedupeKey(userId, categoryId, content, timestamp);
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(raw));
            return Convert.ToHexString(bytes).ToLowerInvariant();
        }
    }
}
