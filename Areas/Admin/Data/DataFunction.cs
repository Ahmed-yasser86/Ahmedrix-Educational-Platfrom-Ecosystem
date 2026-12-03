using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Areas.Admin.Data
{
    public class DataFunctions : IDataFunctions
    {
        private readonly ApplicationDbContext _context;
        private readonly ILogger<DataFunctions> _logger;

        public DataFunctions(ApplicationDbContext context, ILogger<DataFunctions> logger)
        {
            _context = context;
            _logger = logger;
        }

        public async Task UpdateUserCategoryEntityAsync(List<UserCategory> userCategoryItemsToDelete, List<UserCategory> userCategoryItemsToAdd)
        {
            await using var dbContextTransaction = await _context.Database.BeginTransactionAsync();
            try
            {
                if (userCategoryItemsToDelete != null && userCategoryItemsToDelete.Count > 0)
                {
                    _context.RemoveRange(userCategoryItemsToDelete);
                    await _context.SaveChangesAsync();
                }

                if (userCategoryItemsToAdd != null && userCategoryItemsToAdd.Count > 0)
                {
                    _context.AddRange(userCategoryItemsToAdd);
                    await _context.SaveChangesAsync();
                }

                await dbContextTransaction.CommitAsync();
            }
            catch (Exception ex)
            {
                _logger.LogError(ex, "Failed to update user category entities.");
                await dbContextTransaction.RollbackAsync();
                throw;
            }
        }
    }
}
