using System.ComponentModel.DataAnnotations;

namespace OnlineCoursesPlatform.Entities
{
    public static class ChatOutboxStatus
    {
        public const string Pending = "Pending";
        public const string Processed = "Processed";
        public const string Failed = "Failed";
    }

    public class ChatOutboxMessage
    {
        [Key]
        public int Id { get; set; }

        [Required]
        [MaxLength(128)]
        public string IdempotencyKey { get; set; } = string.Empty;

        [Required]
        public int CategoryId { get; set; }

        [Required]
        public string UserId { get; set; } = string.Empty;

        [Required]
        public string Content { get; set; } = string.Empty;

        public DateTime Timestamp { get; set; }

        [Required]
        public string PayloadJson { get; set; } = string.Empty;

        [Required]
        [MaxLength(32)]
        public string Status { get; set; } = ChatOutboxStatus.Pending;

        public DateTime CreatedAt { get; set; }

        public DateTime? ProcessedAt { get; set; }

        public int Attempts { get; set; }

        public string? LastError { get; set; }
    }
}
