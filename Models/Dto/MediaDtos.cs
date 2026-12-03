namespace OnlineCoursesPlatform.Models.Dto;

public class NmsResponse<T>
{
    public bool success { get; set; }
    public T data { get; set; } = default!;
}

public class NmsDataContent
{
    public List<NmsStreamDetail> streams { get; set; } = new();
}

public class NmsStreamDetail
{
    public string name { get; set; } = string.Empty;
    public object? publisher { get; set; }
}

public class LoginData
{
    public string token { get; set; } = string.Empty;
}
