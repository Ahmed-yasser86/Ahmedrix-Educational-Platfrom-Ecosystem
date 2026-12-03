using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Models.ViewModels
{
    public class CategoryDetailsModel
    {
        public IEnumerable<GroupedCategoryItemByCategoryModel> CategoryItems { get; set; }

        public IEnumerable<Category> Categories { get; set; }

    }
}
