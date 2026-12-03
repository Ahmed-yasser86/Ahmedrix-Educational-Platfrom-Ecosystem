using Microsoft.EntityFrameworkCore;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Services;

public class AppointmentService : IAppointmentService
{
    private readonly ApplicationDbContext _context;
    private readonly IEmailService _emailService;

    public AppointmentService(ApplicationDbContext context, IEmailService emailService)
    {
        _context = context;
        _emailService = emailService;
    }

    public async Task<AppointmentToUserModel> BuildAppointmentIndexModelAsync(string userId)
    {
        return new AppointmentToUserModel
        {
            UserId = userId,
            AvailableInstructors = await _context.Instructors.ToListAsync(),
            UserAppointments = await _context.Appointments
                .Include(a => a.Instructor)
                .Where(a => a.StudentId == userId)
                .OrderByDescending(a => a.AppointmentDate)
                .ToListAsync()
        };
    }

    public async Task<(bool success, string? warning, AppointmentToUserModel? model)> CreateAppointmentAsync(string userId, string studentEmail, AppointmentToUserModel model)
    {
        string roomId = new Random().Next(1000000, 9999999).ToString();
        string meetingUrl = $"http://localhost:8448/#{roomId}";
        var appointment = new Appointment
        {
            StudentId = userId,
            InstructorId = model.SelectedInstructorId,
            AppointmentDate = model.SelectedDate,
            Notes = model.Notes,
            Status = "Pending",
            CreatedAt = DateTime.Now,
            RoomUrl = meetingUrl
        };

        _context.Appointments.Add(appointment);
        await _context.SaveChangesAsync();

        string subject = "Class Confirmed - Your Meeting Link";
        string body = $@"
            <h3>Booking Confirmed!</h3>
            <p>Meeting Date: {model.SelectedDate.ToString("f")}</p>
            <p>Link: <a href='{meetingUrl}'>{meetingUrl}</a></p>";

        try
        {
            await _emailService.SendEmailAsync(studentEmail, subject, body);
            return (true, null, null);
        }
        catch
        {
            return (true, "Booked, but email failed.", null);
        }
    }

    public Task<Appointment?> GetAppointmentByIdAsync(int id)
    {
        return _context.Appointments.FindAsync(id).AsTask();
    }

    public async Task SaveChangesAsync()
    {
        await _context.SaveChangesAsync();
    }
}
