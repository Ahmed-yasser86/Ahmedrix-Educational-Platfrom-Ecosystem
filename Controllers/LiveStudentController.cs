using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Areas.Admin.Models;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Services;
using System.Security.Claims;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Controllers
{
    [Authorize]
    public class LiveStudentController : Controller
    {
        private readonly ApplicationDbContext _context;
        private readonly MediaService _mediaService;

        public LiveStudentController(ApplicationDbContext context, MediaService mediaService)
        {
            _context = context;
            _mediaService = mediaService;
        }

        public async Task<IActionResult> Index()
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrWhiteSpace(userId))
                return Forbid();

            var user = await _context.Users
                .Include(u => u.UserCategories)
                .FirstOrDefaultAsync(u => u.Id == userId);

            if (user == null) return Forbid();

            var staleCutoff = DateTime.UtcNow.AddMinutes(-10);
            var activeSessions = await _context.LiveSessions
                .Where(s => !s.IsDeleted && (s.IsActive || s.EndTime == null || s.EndTime > staleCutoff))
                .ToListAsync();

            var activeKeys = await _mediaService.GetActiveStreamKeysAsync();
            var studentLessons = new List<StudentLiveViewModel>();

            if (user.UserCategories != null)
            {
                var categoryIds = user.UserCategories.Select(c => c.CategoryId).ToList();
                var categories = await _context.Categories
                    .Where(c => categoryIds.Contains(c.Id))
                    .ToDictionaryAsync(c => c.Id, c => c.Title);

                var activeKeySet = new HashSet<string>(activeKeys ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
                foreach (var category in user.UserCategories)
                {
                    var session = activeSessions
                        .Where(s => s.CategoryId == category.CategoryId)
                        .OrderByDescending(s => activeKeySet.Contains(s.StreamKey ?? string.Empty))
                        .ThenByDescending(s => s.StartTime)
                        .ThenByDescending(s => s.Id)
                        .FirstOrDefault();

                    var isLiveNow = session != null && !string.IsNullOrEmpty(session.StreamKey) && activeKeySet.Contains(session.StreamKey);

                    studentLessons.Add(new StudentLiveViewModel
                    {
                        CategoryId = category.CategoryId,
                        CategoryTitle = categories.TryGetValue(category.CategoryId, out var title) ? title : "Unknown Course",
                        StreamKey = session?.StreamKey,
                        IsLiveNow = isLiveNow
                    });
                }
            }

            return View(studentLessons);
        }

        public async Task<IActionResult> Watch(string key)
        {
            if (string.IsNullOrWhiteSpace(key)) return RedirectToAction("Index");

            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrWhiteSpace(userId))
                return Forbid();

            var session = await _context.LiveSessions
                .AsNoTracking()
                .FirstOrDefaultAsync(s => s.StreamKey == key && s.IsActive && !s.IsDeleted);
            if (session == null)
                return NotFound();

            var isAdmin = User.IsInRole("Admin");
            var isEnrolled = await _context.UserCategories.AnyAsync(uc =>
                uc.UserId == userId && uc.CategoryId == session.CategoryId);
            if (!isAdmin && !isEnrolled)
                return Forbid();

            ViewBag.StreamKey = key;
            return View();
        }
    }
}