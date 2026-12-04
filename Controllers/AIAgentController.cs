using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace OnlineCoursesPlatform.Controllers
{
    [Authorize]
    public class AIAgentController : Controller
    {
        public IActionResult Chat()
        {
            return View();
        }
    }
}
