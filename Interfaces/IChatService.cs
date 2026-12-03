using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models.Dto;

namespace OnlineCoursesPlatform.Interfaces;

public interface IChatService
{
    Task<List<Category>> GetEnrolledCategoriesAsync(string userId);
    Task<bool> IsUserEnrolledInCategoryAsync(string userId, int categoryId);
    Task<List<ChatHistoryMessageDto>> GetChatHistoryAsync(int roomId);
    Task<string?> GetCategoryTitleAsync(int categoryId);
}
