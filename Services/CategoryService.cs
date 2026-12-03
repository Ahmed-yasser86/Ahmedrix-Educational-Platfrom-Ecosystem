using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;
namespace OnlineCoursesPlatform.Services
{
    public class CategoryService : ICategoryService
    {

        readonly ApplicationDbContext _context;

        public CategoryService(ApplicationDbContext context)
        {
            _context = context;
        }
        public async Task<IEnumerable<Category>> GetCategoriesThatHasContent()
        {
            var CatThatHasContent = await (from Cat in _context.Categories
                                           join
                            CatItem in _context.CategoryItems on Cat.Id
                            equals CatItem.CategoryId
                                           join Cont in _context.Contents
                            on CatItem.Id equals Cont.CatItemId
                                           select new Category
                                           {
                                               Id = Cat.Id,
                                               Title = Cat.Title,
                                               Description = Cat.Description
                                           }).Distinct().ToListAsync();


            return CatThatHasContent;
        }

        public async Task<List<Category>> GetCategoriesCurrentlySavedForUser(string UserId)
        {
            //var CategoriesSavedForUser = from Cat in _context.Categories
            //                             join UserCat in _context.UserCategories
            //                             on Cat.Id equals UserCat.CategoryId
            //                             where UserCat.UserId == _userManager.GetUserId(User)
            //                             join CatItem in _context.CategoryItems
            //                             on Cat.Id equals CatItem.CategoryId
            //                             join Cont in _context.Contents
            //                             on CatItem.Id equals Cont.CatItemId
            //                             select new Category
            //                             {
            //                                 Id = Cat.Id,
            //                                 Title = Cat.Title,
            //                                 Description = Cat.Description
            //                             };


            var CategoriesSavedForUser = await (from userCat in _context.UserCategories
                                                where userCat.UserId == UserId
                                                select new Category
                                                {
                                                    Id = userCat.CategoryId
                                                }).Distinct().ToListAsync();


            return CategoriesSavedForUser;
        }

       public  async Task<List<UserCategory>> GetCategoriesForUserToDelete(string UserId)
        {
            // FIX: Return ALL UserCategory records for this user (not just CategoryId)
            var CategoriesForUserToDelete = await (from userCat in _context.UserCategories
                                                   where userCat.UserId == UserId
                                                   select new UserCategory
                                                   {
                                                       Id = userCat.Id, // FIX: Use UserCategory.Id, not CategoryId
                                                       CategoryId = userCat.CategoryId,
                                                       UserId = userCat.UserId
                                                   }).ToListAsync();

            return CategoriesForUserToDelete;
        }

      public   List<UserCategory> GetCategoriesToAdd(string[] categoriesSelected, string userId)
        {
            var categoriesToAdd = (from categoryId in categoriesSelected
                                   select new UserCategory
                                   {
                                       UserId = userId,
                                       CategoryId = int.Parse(categoryId)
                                   }).ToList();

            return categoriesToAdd;
        }

        public async Task<bool> IsUserSubscribedAsync(int categoryId, string userId)
        {
            return await _context.UserCategories.AnyAsync(uc => uc.CategoryId == categoryId && uc.UserId == userId);
        }

        public async Task<(bool isSubscribed, string message)> ToggleSubscriptionAsync(int categoryId, string userId)
        {
            var existingSubscription = await _context.UserCategories
                .FirstOrDefaultAsync(uc => uc.CategoryId == categoryId && uc.UserId == userId);

            if (existingSubscription != null)
            {
                _context.UserCategories.Remove(existingSubscription);
                await _context.SaveChangesAsync();
                return (false, "Unsubscribed successfully");
            }

            _context.UserCategories.Add(new UserCategory
            {
                CategoryId = categoryId,
                UserId = userId
            });
            await _context.SaveChangesAsync();
            return (true, "Subscribed successfully");
        }

        public async Task<CategoryDetailsModel> GetHomePageModelForUserAsync(string userId)
        {
            var categoryItemDetails = await (from catItem in _context.CategoryItems
                                             join category in _context.Categories on catItem.CategoryId equals category.Id
                                             join content in _context.Contents on catItem.Id equals content.CatItemId
                                             join userCat in _context.UserCategories on category.Id equals userCat.CategoryId
                                             join mediaType in _context.MediaTypes on catItem.MediaTypeId equals mediaType.Id
                                             where userCat.UserId == userId
                                             select new CategoryItemDetailsModel
                                             {
                                                 CategoryId = category.Id,
                                                 CategoryTitle = category.Title,
                                                 CategoryItemId = catItem.Id,
                                                 CategoryItemTitle = catItem.Title,
                                                 CategoryItemDescription = catItem.Description,
                                                 MediaImagePath = mediaType.ImagePath
                                             }).ToListAsync();

            var grouped = from item in categoryItemDetails
                          group item by item.CategoryId into g
                          select new GroupedCategoryItemByCategoryModel
                          {
                              Id = g.Key,
                              Title = g.Select(i => i.CategoryTitle).FirstOrDefault() ?? string.Empty,
                              Items = g
                          };

            return new CategoryDetailsModel
            {
                CategoryItems = grouped.ToList(),
                Categories = Enumerable.Empty<Category>()
            };
        }

        public async Task<CategoryDetailsModel> GetHomePageModelForAnonymousAsync()
        {
            var categories = await (from category in _context.Categories
                                    join catItem in _context.CategoryItems on category.Id equals catItem.CategoryId
                                    join content in _context.Contents on catItem.Id equals content.CatItemId
                                    select new Category
                                    {
                                        Id = category.Id,
                                        Title = category.Title,
                                        Description = category.Description,
                                        ThumbnailImagePath = category.ThumbnailImagePath
                                    }).Distinct().ToListAsync();

            return new CategoryDetailsModel
            {
                Categories = categories,
                CategoryItems = Enumerable.Empty<GroupedCategoryItemByCategoryModel>()
            };
        }
    }
}
