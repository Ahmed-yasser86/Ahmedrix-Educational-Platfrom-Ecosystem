using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;

namespace OnlineCoursesPlatform.Controllers
{
    [AllowAnonymous]
    public class CategoriesController : Controller
    {
        private readonly ApplicationDbContext _context;
        private readonly ICategoryService _categoryService;
        private readonly UserManager<ApplicationUser> _userManager;

        // Constructor
        public CategoriesController(
            ApplicationDbContext context,
            ICategoryService categoryService,
            UserManager<ApplicationUser> userManager)
        {
            _context = context;
            _categoryService = categoryService;
            _userManager = userManager;
        }

        // Index Action - GET
        public async Task<ActionResult> Index()
        {
            IEnumerable<Category> CatList = await _categoryService.GetCategoriesThatHasContent();
            return View("~/Views/Shared/Partials/_BrowseAllCoursesForNonRegistered.cshtml", CatList);
        }

        public async Task<IActionResult> Details(int? id)
        {
            if (id == null)
            {
                return NotFound();
            }

            var category = await _context.Categories
                .Include(c => c.CategoryItems)
                .FirstOrDefaultAsync(m => m.Id == id);

            if (category == null)
            {
                return NotFound();
            }

            return View("~/Views/Shared/Partials/_DisplayCourseCardInfo.cshtml", category);
        }

        [HttpGet]
        public async Task<IActionResult> IsUserSubscribed(int categoryId)
        {
            if (!User.Identity.IsAuthenticated)
            {
                return Json(new { isSubscribed = false });
            }

            var userId = _userManager.GetUserId(User);
            if (string.IsNullOrWhiteSpace(userId))
            {
                return Json(new { isSubscribed = false });
            }

            var isSubscribed = await _categoryService.IsUserSubscribedAsync(categoryId, userId);
            return Json(new { isSubscribed });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ToggleSubscription(int categoryId)
        {
            if (!User.Identity.IsAuthenticated)
            {
                return Json(new
                {
                    success = false,
                    message = "Please login to subscribe",
                    requiresLogin = true
                });
            }

            var userId = _userManager.GetUserId(User);

            try
            {
                var (isSubscribed, message) = await _categoryService.ToggleSubscriptionAsync(categoryId, userId);
                return Json(new
                {
                    success = true,
                    isSubscribed,
                    message
                });
            }
            catch (Exception)
            {
                return Json(new
                {
                    success = false,
                    message = "An error occurred while updating subscription."
                });
            }
        }
    }
}