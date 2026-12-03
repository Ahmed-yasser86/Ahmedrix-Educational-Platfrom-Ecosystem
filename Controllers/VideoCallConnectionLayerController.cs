using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using System.Security.Claims;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

    namespace OnlineCoursesPlatform.Controllers
    {
    [Route("api/[controller]")]
    [ApiController]
    [Authorize]
    public class VideoCallConnectionLayerController : Controller
        {


        private readonly UserManager<ApplicationUser> _userManager;
        private readonly IEmailService _emailService;
        private readonly ApplicationDbContext _context; 
        public VideoCallConnectionLayerController(UserManager<ApplicationUser> userManager, IEmailService emailService,ApplicationDbContext context)
        {
            _userManager = userManager;
            _emailService = emailService;
            _context = context;
        }

        //[HttpGet("StartVedioCall")]
        //    public IActionResult StartVedioCall()
        //    {
        //    var userId = _userManager.GetUserId(User);
        //    return Redirect($"http://localhost:3000?userId={userId}");
        //}




        [EnableRateLimiting("api-sensitive")]
        [HttpPost("save-room")]
        [IgnoreAntiforgeryToken]
        public IActionResult SaveRoomUrl([FromBody] RoomSaveRequest request)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrWhiteSpace(userId))
                return Forbid();

            if (request == null || string.IsNullOrWhiteSpace(request.RoomUrl))
                return BadRequest(new { error = "Data is missing" });

            var appointment = _context.Appointments.FirstOrDefault(a => a.RoomUrl == request.RoomUrl);
            if (appointment == null)
                return NotFound(new { error = "Appointment not found" });

            var isAdmin = User.IsInRole("Admin");
            if (!isAdmin && !string.Equals(appointment.StudentId, userId, StringComparison.Ordinal))
                return Forbid();

            var now = DateTime.UtcNow;
            var appointmentDate = appointment.AppointmentDate.Kind == DateTimeKind.Unspecified
                ? DateTime.SpecifyKind(appointment.AppointmentDate, DateTimeKind.Utc)
                : appointment.AppointmentDate.ToUniversalTime();
            var timeDifference = now - appointmentDate;

            if (Math.Abs(timeDifference.TotalMinutes) <= 30 &&
                string.Equals(appointment.Status, "Pending", StringComparison.OrdinalIgnoreCase))
            {
                appointment.Status = "attended";
                _context.SaveChanges();
            }

            return Ok(new { message = "Saved successfully" });
        }


        [HttpGet("Details/{id}")]
            public ActionResult Details(int id)
            {
                return View();
            }

            [HttpGet("Delete/{id}")]
            public ActionResult Delete(int id)
            {
                return View();
            }
        }
    }

