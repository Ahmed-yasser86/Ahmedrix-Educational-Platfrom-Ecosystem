namespace OnlineCoursesPlatform.Models.Dto;

public class ChatHistoryMessageDto
{
    public string senderId { get; set; } = string.Empty;
    public string? senderName { get; set; }
    public string content { get; set; } = string.Empty;
    public DateTime timestamp { get; set; }
}
