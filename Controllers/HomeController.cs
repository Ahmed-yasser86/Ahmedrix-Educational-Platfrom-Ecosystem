using System.Diagnostics;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using OnlineCoursesPlatform.Interfaces;
using OnlineCoursesPlatform.Models;
using OnlineCoursesPlatform.Models.ViewModels;
using OnlineCoursesPlatform.Models.Requests;

namespace OnlineCoursesPlatform.Controllers;

[AllowAnonymous]
public class HomeController : Controller
{
    private readonly ILogger<HomeController> _logger;
    private readonly SignInManager<ApplicationUser> _signInManager;
    private readonly UserManager<ApplicationUser> _userManager;
    private readonly ICategoryService _categoryService;

    public HomeController(
        ILogger<HomeController> logger,
        SignInManager<ApplicationUser> signInManager,
        UserManager<ApplicationUser> userManager,
        ICategoryService categoryService)
    {
        _logger = logger;
        _signInManager = signInManager;
        _userManager = userManager;
        _categoryService = categoryService;
    }

    public async Task<IActionResult> Index()
    {
        if (_signInManager.IsSignedIn(User))
        {
            var user = await _userManager.GetUserAsync(User);
            if (user != null)
            {
                var model = await _categoryService.GetHomePageModelForUserAsync(user.Id);
                return View(model);
            }
        }

        var anonymousModel = await _categoryService.GetHomePageModelForAnonymousAsync();
        return View(anonymousModel);
    }

    public IActionResult AboutUs()
    {
        return View("AboutUs");
    }

    public IActionResult Privacy()
    {
        return View();
    }

    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error()
    {
        return View(new ErrorViewModel { RequestId = Activity.Current?.Id ?? HttpContext.TraceIdentifier });
    }
}
