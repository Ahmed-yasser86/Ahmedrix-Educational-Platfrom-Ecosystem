using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;

namespace OnlineCoursesPlatform.Controllers;

[Authorize]
public class ChatController : Controller
{
    private readonly IChatService _chatService;
    private readonly UserManager<ApplicationUser> _userManager;

    public ChatController(IChatService chatService, UserManager<ApplicationUser> userManager)
    {
        _chatService = chatService;
        _userManager = userManager;
    }

    public async Task<IActionResult> Index()
    {
        var userId = _userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId))
        {
            return Forbid();
        }

        var myCourses = await _chatService.GetEnrolledCategoriesAsync(userId);
        return View(myCourses);
    }

    [Route("Chat/history/{roomId}")]
    public async Task<IActionResult> GetHistory(int roomId)
    {
        var userId = _userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId))
        {
            return Forbid();
        }

        var isEnrolled = await _chatService.IsUserEnrolledInCategoryAsync(userId, roomId);
        if (!isEnrolled && !User.IsInRole("Admin"))
        {
            return Forbid();
        }

        var messages = await _chatService.GetChatHistoryAsync(roomId);
        return Ok(messages);
    }

    public async Task<IActionResult> Room(int id)
    {
        var userId = _userManager.GetUserId(User);
        if (string.IsNullOrEmpty(userId))
        {
            return Forbid();
        }

        var isEnrolled = await _chatService.IsUserEnrolledInCategoryAsync(userId, id);
        if (!isEnrolled && !User.IsInRole("Admin"))
        {
            return Forbid();
        }

        ViewBag.RoomId = id;
        ViewBag.UserId = userId;
        ViewBag.UserName = _userManager.GetUserName(User);
        ViewBag.CourseTitle = await _chatService.GetCategoryTitleAsync(id) ?? "Chat Room";
        return View();
    }
}
