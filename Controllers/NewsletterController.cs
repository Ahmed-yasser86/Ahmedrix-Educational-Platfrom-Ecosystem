using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Controllers
{
    [AllowAnonymous]
    public class NewsletterController : Controller
    {
        private readonly ApplicationDbContext _context;

        public NewsletterController(ApplicationDbContext context)
        {
            _context = context;
        }

        [EnableRateLimiting("public-post")]
        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Subscribe(string email)
        {
            var normalizedEmail = email?.Trim();

            if (string.IsNullOrWhiteSpace(normalizedEmail))
            {
                return Json(new { success = false, message = "A valid email is required." });
            }

            if (normalizedEmail.Length > 254 || !new EmailAddressAttribute().IsValid(normalizedEmail))
            {
                return Json(new { success = false, message = "A valid email is required." });
            }

            var exists = await _context.Newsletters.AnyAsync(n => n.Email == normalizedEmail);
            if (exists)
            {
                return Json(new { success = false, message = "Unable to complete subscription." });
            }

            _context.Newsletters.Add(new Newsletter { Email = normalizedEmail });
            await _context.SaveChangesAsync();

            return Json(new { success = true, message = "Subscribed successfully." });
        }
    }
}


