using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models.Dto;
using System.Security.Cryptography;
using System.Text;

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

            var candidates = new List<ChatMessage>();
            foreach (var m in messages)
            {
                if (!int.TryParse(m.RoomId, out var roomId) || roomId <= 0)
                {
                    _logger.LogWarning("Skipping chat sync message with invalid RoomId: {RoomId}", m.RoomId);
                    continue;
                }

                var ts = m.Timestamp;
                candidates.Add(new ChatMessage
                {
                    UserId = m.SenderId,
                    CategoryId = roomId,
                    Content = m.Content,
                    Timestamp = ts,
                    SyncDedupeKey = ComputeSyncDedupeKey(m.SenderId, roomId, m.Content, ts)
                });
            }

            if (candidates.Count == 0)
                return BadRequest("No valid messages to sync.");

            var categoryIds = candidates.Select(c => c.CategoryId).Distinct().ToList();
            var minTs = candidates.Min(c => c.Timestamp).AddSeconds(-2);
            var maxTs = candidates.Max(c => c.Timestamp).AddSeconds(2);

            var existing = await _context.ChatMessages
                .Where(m => categoryIds.Contains(m.CategoryId) && m.Timestamp >= minTs && m.Timestamp <= maxTs)
                .Select(m => new { m.UserId, m.CategoryId, m.Content, m.Timestamp })
                .ToListAsync();

            var existingKeys = new HashSet<string>(existing.Select(e => DedupeKey(e.UserId, e.CategoryId, e.Content, e.Timestamp)));
            var batchKeys = new HashSet<string>();
            var entities = new List<ChatMessage>();

            foreach (var c in candidates)
            {
                var key = DedupeKey(c.UserId, c.CategoryId, c.Content, c.Timestamp);
                if (existingKeys.Contains(key) || !batchKeys.Add(key))
                {
                    continue;
                }
                entities.Add(c);
            }

            var skipped = candidates.Count - entities.Count;
            if (entities.Count > 0)
            {
                await _context.ChatMessages.AddRangeAsync(entities);
                try
                {
                    await _context.SaveChangesAsync();
                }
                catch (DbUpdateException ex)
                {
                    // Concurrent/idempotent sync race: unique SyncDedupeKey constraint means messages already persisted.
                    _logger.LogInformation(ex, "Chat sync idempotency conflict; treating as already synced.");
                    _context.ChangeTracker.Clear();
                    return Ok(new { count = 0, skipped = candidates.Count, message = "Synced idempotently" });
                }
            }

            return Ok(new { count = entities.Count, skipped, message = "Synced successfully" });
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
