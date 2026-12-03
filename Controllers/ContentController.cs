using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Controllers
{
    [Authorize]
    public class ContentController : Controller
    {
        private readonly ApplicationDbContext _context;

        public ContentController(ApplicationDbContext applicationDbContext)
        {
            _context = applicationDbContext;
        }

        public async Task<IActionResult> Index(int CategoryItemId)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrEmpty(userId))
            {
                return Forbid();
            }

            var content = await _context.Contents
                .Include(c => c.CategoryItem)
                .Where(c => c.CatItemId == CategoryItemId)
                .Select(c => new Content
                {
                    Id = c.Id,
                    Title = c.Title,
                    HTMLContent = c.HTMLContent,
                    VideoLink = c.VideoLink,
                    CatItemId = c.CatItemId,
                    CategoryId = c.CategoryItem.CategoryId
                })
                .FirstOrDefaultAsync();

            if (content == null)
            {
                return NotFound();
            }

            var isAdmin = User.IsInRole("Admin");
            var isEnrolled = await _context.UserCategories.AnyAsync(uc =>
                uc.UserId == userId && uc.CategoryId == content.CategoryId);

            if (!isAdmin && !isEnrolled)
            {
                return Forbid();
            }

            return View(content);
        }
    }
}
