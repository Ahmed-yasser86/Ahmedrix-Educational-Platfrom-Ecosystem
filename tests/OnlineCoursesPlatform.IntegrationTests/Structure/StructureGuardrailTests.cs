using System;

namespace OnlineCoursesPlatform.IntegrationTests.Structure;

public class StructureGuardrailTests
{
    private static string RepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir != null && !File.Exists(Path.Combine(dir.FullName, "OnlineCoursesPlatform.csproj")))
            dir = dir.Parent;
        return dir?.FullName ?? throw new DirectoryNotFoundException("Repo root not found");
    }

    [Fact]
    public void SharedRoot_ContainsOnlyCrossCuttingFiles()
    {
        var root = RepoRoot();
        var shared = Path.Combine(root, "Views", "Shared");
        var allowed = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "_Layout.cshtml","_Layout.cshtml.css","_ValidationScriptsPartial.cshtml","Error.cshtml","AboutUs.cshtml","InstructorView.cshtml","Partials"
        };
        var actual = Directory.GetFileSystemEntries(shared).Select(Path.GetFileName).Where(n => n != null).Select(n => n!).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var unexpected = actual.Except(allowed).OrderBy(x => x).ToArray();
        Assert.True(unexpected.Length == 0, "Unexpected Shared root entries: " + string.Join(", ", unexpected));
    }

    [Fact]
    public void NoAppoinmentsTypoFolderExists()
    {
        var root = RepoRoot();
        Assert.False(Directory.Exists(Path.Combine(root, "Views", "Appoinments")), "Typo folder Views/Appoinments should not exist");
    }

    [Fact]
    public void Models_AreOrganizedByIntent()
    {
        var root = RepoRoot();
        var models = Path.Combine(root, "Models");
        var rootFiles = Directory.GetFiles(models, "*.cs").Select(Path.GetFileName).OrderBy(x => x).ToArray();
        Assert.True(rootFiles.Length == 0, "Models root should not contain loose .cs files: " + string.Join(", ", rootFiles));
        Assert.True(Directory.Exists(Path.Combine(models, "ViewModels")), "Models/ViewModels missing");
        Assert.True(Directory.Exists(Path.Combine(models, "Requests")), "Models/Requests missing");
    }
}
