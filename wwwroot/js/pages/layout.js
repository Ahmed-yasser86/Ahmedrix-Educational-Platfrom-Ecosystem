$(function () {
    $('#newsletterForm').submit(function (e) {
        e.preventDefault();
        var email = $('#subscriberEmail').val();
        var messageArea = $('#newsletterMessage');

        var token = $('#newsletterForm input[name="__RequestVerificationToken"]').val();
        $.post('/Newsletter/Subscribe', { email: email, __RequestVerificationToken: token }, function (response) {
            if (response.success) {
                messageArea.css('color', 'green').text(response.message).show();
                $('#subscriberEmail').val('');
            } else {
                messageArea.css('color', 'red').text(response.message).show();
            }
        });
    });
});

function PresentClosableBootstrapAlert(placeHolderId, alertType, alertHeading, alertMessage) {
    if (alertMessage === undefined) {
        alertMessage = alertHeading;
        alertHeading = "";
    }

    var allowedTypes = { primary: 1, secondary: 1, success: 1, danger: 1, warning: 1, info: 1, light: 1, dark: 1 };
    var safeType = allowedTypes[alertType] ? alertType : "info";
    var selector = placeHolderId.charAt(0) === "#" ? placeHolderId : "#" + placeHolderId;

    var alertDiv = $("<div></div>")
        .addClass("alert alert-" + safeType + " alert-dismissible fade show")
        .attr("role", "alert");

    if (alertHeading) {
        alertDiv.append($("<strong></strong>").text(alertHeading));
        if (alertMessage !== undefined && alertMessage !== null && String(alertMessage) !== "") {
            alertDiv.append(document.createElement("br"));
        }
    }

    if (alertMessage !== undefined && alertMessage !== null && String(alertMessage) !== "") {
        alertDiv.append(document.createTextNode(String(alertMessage)));
    }

    alertDiv.append(
        $("<button></button>")
            .attr("type", "button")
            .addClass("btn-close")
            .attr("data-bs-dismiss", "alert")
            .attr("aria-label", "Close")
    );

    $(selector).empty().append(alertDiv);
}
