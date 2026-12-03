using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Interfaces;

public interface IAppointmentService
{
    Task<AppointmentToUserModel> BuildAppointmentIndexModelAsync(string userId);
    Task<(bool success, string? warning, AppointmentToUserModel? model)> CreateAppointmentAsync(string userId, string studentEmail, AppointmentToUserModel model);
    Task<Appointment?> GetAppointmentByIdAsync(int id);
    Task SaveChangesAsync();
}
