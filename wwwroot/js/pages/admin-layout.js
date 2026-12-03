document.addEventListener('DOMContentLoaded', function () {
    var sidebarToggle = document.getElementById('sidebarToggle');
    if (sidebarToggle) {
        sidebarToggle.addEventListener('click', function () {
            document.querySelector('.admin-container').classList.toggle('sidebar-collapsed');
        });
    }

    var aiAdminAssistant = document.getElementById('aiAdminAssistant');
    if (aiAdminAssistant) {
        aiAdminAssistant.addEventListener('click', function () {
            var question = prompt('AI Admin Assistant: How can I help you?');
            if (question) {
                alert('I\'ll help you with: ' + question + '\n\nThis feature will be enhanced with real AI integration.');
            }
        });
    }
});
