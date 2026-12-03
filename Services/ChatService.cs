using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models.Dto;

namespace OnlineCoursesPlatform.Services;

public class ChatService : IChatService
{
    private readonly ApplicationDbContext _context;

    public ChatService(ApplicationDbContext context)
    {
        _context = context;
    }

    public async Task<List<Category>> GetEnrolledCategoriesAsync(string userId)
    {
        var myCoursesids = await _context.UserCategories
            .Where(u => u.UserId == userId)
            .Select(u => u.CategoryId)
            .ToListAsync();

        return await _context.Categories.Where(c => myCoursesids.Contains(c.Id)).ToListAsync();
    }

    public Task<bool> IsUserEnrolledInCategoryAsync(string userId, int categoryId)
    {
        return _context.UserCategories.AnyAsync(uc => uc.UserId == userId && uc.CategoryId == categoryId);
    }

    public async Task<List<ChatHistoryMessageDto>> GetChatHistoryAsync(int roomId)
    {
        return await _context.ChatMessages
            .Where(m => m.CategoryId == roomId)
            .OrderByDescending(m => m.Timestamp)
            .Take(50)
            .Join(_context.Users,
                message => message.UserId,
                user => user.Id,
                (message, user) => new ChatHistoryMessageDto
                {
                    senderId = message.UserId.ToString(),
                    senderName = user.UserName,
                    content = message.Content,
                    timestamp = message.Timestamp
                })
            .OrderBy(m => m.timestamp)
            .ToListAsync();
    }

    public async Task<string?> GetCategoryTitleAsync(int categoryId)
    {
        return await _context.Categories
            .Where(c => c.Id == categoryId)
            .Select(c => c.Title)
            .FirstOrDefaultAsync();
    }
}
