using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using System.Security.Claims;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Controllers
{
    [Authorize]
    public class AppointmentController : Controller
    {
        private readonly IAppointmentService _appointmentService;

        public AppointmentController(IAppointmentService appointmentService)
        {
            _appointmentService = appointmentService;
        }

        public async Task<IActionResult> Index()
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrEmpty(userId))
            {
                return Forbid();
            }

            var model = await _appointmentService.BuildAppointmentIndexModelAsync(userId);
            return View("Index", model);
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> CreateAppointment(AppointmentToUserModel model)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrEmpty(userId))
            {
                return Forbid();
            }

            if (ModelState.IsValid)
            {
                var studentEmail = User.FindFirstValue(ClaimTypes.Email) ?? string.Empty;
                var (success, warning, _) = await _appointmentService.CreateAppointmentAsync(userId, studentEmail, model);
                if (success)
                {
                    if (string.IsNullOrWhiteSpace(warning))
                        TempData["Success"] = "Appointment booked and email sent!";
                    else
                        TempData["Warning"] = warning;

                    return RedirectToAction(nameof(Index));
                }
            }

            var refreshed = await _appointmentService.BuildAppointmentIndexModelAsync(userId);
            refreshed.SelectedInstructorId = model.SelectedInstructorId;
            refreshed.SelectedDate = model.SelectedDate;
            refreshed.Notes = model.Notes;
            return View("Index", refreshed);
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Cancel(int id)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrEmpty(userId))
            {
                return Forbid();
            }

            var appointment = await _appointmentService.GetAppointmentByIdAsync(id);
            if (appointment == null)
            {
                return NotFound();
            }

            if (appointment.StudentId != userId && !User.IsInRole("Admin"))
            {
                return Forbid();
            }

            appointment.Status = "Cancelled";
            await _appointmentService.SaveChangesAsync();

            return RedirectToAction(nameof(Index));
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Complete(int id)
        {
            var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
            if (string.IsNullOrEmpty(userId))
            {
                return Forbid();
            }

            var appointment = await _appointmentService.GetAppointmentByIdAsync(id);
            if (appointment == null)
            {
                return NotFound();
            }

            if (appointment.StudentId != userId && !User.IsInRole("Admin"))
            {
                return Forbid();
            }

            appointment.Status = "Completed";
            await _appointmentService.SaveChangesAsync();

            return RedirectToAction(nameof(Index));
        }
    }
}
