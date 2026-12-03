namespace OnlineCoursesPlatform.Models.ViewModels;

public class StudentLiveViewModel
{
    public int CategoryId { get; set; }
    public string CategoryTitle { get; set; } = string.Empty;
    public string? StreamKey { get; set; }
    public bool IsLiveNow { get; set; }
}