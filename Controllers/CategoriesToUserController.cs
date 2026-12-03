using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Controllers
{
    [Authorize]
    public class CategoriesToUserController : Controller
    {
        private readonly ApplicationDbContext _context;
        private readonly UserManager<ApplicationUser> _userManager;
        private readonly IDataFunction _dataFunction;
        private readonly ICategoryService _categoryService;

        public CategoriesToUserController(ApplicationDbContext context, UserManager<ApplicationUser> userManager, IDataFunction dataFunction, ICategoryService categoryService)
        {
            _context = context;
            _userManager = userManager;
            _dataFunction = dataFunction;
            _categoryService = categoryService;
        }

        public async Task<IActionResult> Index()
        {
            var user = await _userManager.GetUserAsync(User);
            if (user == null)
            {
                return Forbid();
            }

            var catToUser = new CategoriesToUserModel();
            IEnumerable<Category> catList = await _categoryService.GetCategoriesThatHasContent();

            catToUser.categories = catList.ToList();
            catToUser.UserId = user.Id;
            catToUser.CategoriesSelected = await _categoryService.GetCategoriesCurrentlySavedForUser(user.Id);
            return View(catToUser);
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Index(string[]? CategoriesSelected)
        {
            var user = await _userManager.GetUserAsync(User);
            if (user == null)
            {
                return Forbid();
            }

            var selected = CategoriesSelected ?? Array.Empty<string>();
            var categoriesForDeletion = await _categoryService.GetCategoriesForUserToDelete(user.Id);
            var categoriesForAdding = _categoryService.GetCategoriesToAdd(selected, user.Id);

            await _dataFunction.UpdateUserCategoryEntityAsync(categoriesForDeletion, categoriesForAdding);
            return RedirectToAction("Index", "Home");
        }
    }
}
