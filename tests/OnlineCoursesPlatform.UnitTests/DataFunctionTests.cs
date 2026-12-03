using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using OnlineCoursesPlatform.Data;
using OnlineCoursesPlatform.Entities;
using AdminDataFunction = OnlineCoursesPlatform.Areas.Admin.Data.DataFunctions;

namespace OnlineCoursesPlatform.UnitTests;

public class DataFunctionTests
{
    private static async Task<ApplicationDbContext> CreateContextAsync(SqliteConnection connection)
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseSqlite(connection)
            .Options;
        var context = new ApplicationDbContext(options);
        await context.Database.EnsureCreatedAsync();
        await context.Database.ExecuteSqlRawAsync("PRAGMA foreign_keys = OFF;");
        return context;
    }

    [Fact]
    public async Task UpdateUserCategoryEntityAsync_CommitsChanges()
    {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using (var seedContext = await CreateContextAsync(connection))
        {
            seedContext.UserCategories.Add(new UserCategory { UserId = "u1", CategoryId = 1 });
            seedContext.UserCategories.Add(new UserCategory { UserId = "u1", CategoryId = 2 });
            await seedContext.SaveChangesAsync();
        }

        await using (var context = await CreateContextAsync(connection))
        {
            var sut = new DataFunction(context, NullLogger<DataFunction>.Instance);
            var toDelete = await context.UserCategories.Where(x => x.CategoryId == 1).ToListAsync();
            var toAdd = new List<UserCategory> { new() { UserId = "u1", CategoryId = 3 } };

            await sut.UpdateUserCategoryEntityAsync(toDelete, toAdd);
        }

        await using (var verifyContext = await CreateContextAsync(connection))
        {
            var ids = await verifyContext.UserCategories.Select(x => x.CategoryId).OrderBy(x => x).ToListAsync();
            Assert.Equal(new[] { 2, 3 }, ids);
        }
    }

    [Fact]
    public async Task UpdateUserCategoryEntityAsync_RollsBackAndRethrows_OnFailure()
    {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using (var seedContext = await CreateContextAsync(connection))
        {
            seedContext.UserCategories.Add(new UserCategory { UserId = "u1", CategoryId = 1 });
            await seedContext.SaveChangesAsync();
        }

        await using (var context = await CreateContextAsync(connection))
        {
            var sut = new DataFunction(context, NullLogger<DataFunction>.Instance);
            var toDelete = await context.UserCategories.ToListAsync();
            var toAdd = new List<UserCategory> { new() { UserId = null!, CategoryId = 2 } };

            await Assert.ThrowsAnyAsync<Exception>(() => sut.UpdateUserCategoryEntityAsync(toDelete, toAdd));
        }

        await using (var verifyContext = await CreateContextAsync(connection))
        {
            var ids = await verifyContext.UserCategories.Select(x => x.CategoryId).ToListAsync();
            Assert.Equal(new[] { 1 }, ids);
        }
    }

    [Fact]
    public async Task AdminDataFunctions_UpdateUserCategoryEntityAsync_RollsBackAndRethrows_OnFailure()
    {
        await using var connection = new SqliteConnection("DataSource=:memory:");
        await connection.OpenAsync();

        await using (var seedContext = await CreateContextAsync(connection))
        {
            seedContext.UserCategories.Add(new UserCategory { UserId = "u1", CategoryId = 1 });
            await seedContext.SaveChangesAsync();
        }

        await using (var context = await CreateContextAsync(connection))
        {
            var sut = new AdminDataFunction(context, NullLogger<AdminDataFunction>.Instance);
            var toDelete = await context.UserCategories.ToListAsync();
            var toAdd = new List<UserCategory> { new() { UserId = null!, CategoryId = 2 } };

            await Assert.ThrowsAnyAsync<Exception>(() => sut.UpdateUserCategoryEntityAsync(toDelete, toAdd));
        }

        await using (var verifyContext = await CreateContextAsync(connection))
        {
            var ids = await verifyContext.UserCategories.Select(x => x.CategoryId).ToListAsync();
            Assert.Equal(new[] { 1 }, ids);
        }
    }
}


