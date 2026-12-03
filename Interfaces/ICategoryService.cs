using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models;

namespace OnlineCoursesPlatform.Interfaces
{
    public interface ICategoryService
    {
        Task<IEnumerable<Category>> GetCategoriesThatHasContent();
        Task<List<Category>> GetCategoriesCurrentlySavedForUser(string userId);

        Task<List<UserCategory>> GetCategoriesForUserToDelete(string userId);

        List<UserCategory> GetCategoriesToAdd(string[] categoriesSelected, string userId);
        Task<bool> IsUserSubscribedAsync(int categoryId, string userId);
        Task<(bool isSubscribed, string message)> ToggleSubscriptionAsync(int categoryId, string userId);
        Task<CategoryDetailsModel> GetHomePageModelForUserAsync(string userId);
        Task<CategoryDetailsModel> GetHomePageModelForAnonymousAsync();
    }
}
