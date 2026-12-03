using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Data
{
    public class DataFunction : IDataFunction
    {
        private readonly ApplicationDbContext _context;
        private readonly ILogger<DataFunction> _logger;

        public DataFunction(ApplicationDbContext context, ILogger<DataFunction> logger)
        {
            _context = context;
            _logger = logger;
        }

        public Task UpdateUserCategoryEntityAsyc(List<UserCategory> userCatToDelete, List<UserCategory> userCatToAdd)
        {
            return UpdateUserCategoryEntityAsync(userCatToDelete, userCatToAdd);
        }

        public async Task UpdateUserCategoryEntityAsync(List<UserCategory> userCatToDelete, List<UserCategory> userCatToAdd)
        {
            await using var dbContextTransaction = await _context.Database.BeginTransactionAsync();
            try
            {
                if (userCatToDelete != null && userCatToDelete.Count > 0)
                {
                    _context.RemoveRange(userCatToDelete);
                    await _context.SaveChangesAsync();
                }

                if (userCatToAdd != null && userCatToAdd.Count > 0)
                {
                    _context.AddRange(userCatToAdd);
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
