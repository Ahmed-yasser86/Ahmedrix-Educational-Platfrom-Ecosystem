using OnlineCoursesPlatform.Entities;

namespace OnlineCoursesPlatform.Data
{
    public interface IDataFunction
    {
        Task UpdateUserCategoryEntityAsync(List<UserCategory> userCatToDelete, List<UserCategory> userCatToAdd);
        Task UpdateUserCategoryEntityAsyc(List<UserCategory> userCatToDelete, List<UserCategory> userCatToAdd);
    }
}
