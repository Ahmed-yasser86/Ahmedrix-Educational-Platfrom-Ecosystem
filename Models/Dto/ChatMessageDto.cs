using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace OnlineCoursesPlatform.Models.Dto
{
    public class ChatMessageDto
    {
        public string SenderId { get; set; } = string.Empty;

        [JsonConverter(typeof(StringOrNumberJsonConverter))]
        public string RoomId { get; set; } = string.Empty;

        public string Content { get; set; } = string.Empty;
        public DateTime Timestamp { get; set; }
    }

    internal sealed class StringOrNumberJsonConverter : JsonConverter<string>
    {
        public override string? Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
        {
            return reader.TokenType switch
            {
                JsonTokenType.String => reader.GetString(),
                JsonTokenType.Number when reader.TryGetInt64(out var l) => l.ToString(CultureInfo.InvariantCulture),
                JsonTokenType.Number => reader.GetDouble().ToString(CultureInfo.InvariantCulture),
                JsonTokenType.Null => null,
                _ => throw new JsonException($"Unexpected token {reader.TokenType} for RoomId.")
            };
        }

        public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options)
        {
            writer.WriteStringValue(value);
        }
    }
}
