using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace OnlineCoursesPlatform.Migrations
{
    /// <inheritdoc />
    public partial class AddChatSyncDedupeKey : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SyncDedupeKey",
                table: "ChatMessages",
                type: "nvarchar(128)",
                maxLength: 128,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_ChatMessages_SyncDedupeKey",
                table: "ChatMessages",
                column: "SyncDedupeKey",
                unique: true,
                filter: "[SyncDedupeKey] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ChatMessages_SyncDedupeKey",
                table: "ChatMessages");

            migrationBuilder.DropColumn(
                name: "SyncDedupeKey",
                table: "ChatMessages");
        }
    }
}
