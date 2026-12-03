function PresentClosableBootstrapAlert(placeHolderElemId, alertType, alertHeading, alertMessage) {
    if (alertMessage === undefined) {
        alertMessage = alertHeading;
        alertHeading = "";
    }

    var allowedTypes = { primary: 1, secondary: 1, success: 1, danger: 1, warning: 1, info: 1, light: 1, dark: 1 };
    var safeType = allowedTypes[alertType] ? alertType : "info";

    var alertDiv = $("<div></div>")
        .addClass("alert alert-" + safeType + " alert-dismissible fade show")
        .attr("role", "alert");

    if (alertHeading) {
        alertDiv.append($("<strong></strong>").text(alertHeading));
        alertDiv.append(document.createElement("br"));
    }

    if (alertMessage !== undefined && alertMessage !== null) {
        alertDiv.append(document.createTextNode(String(alertMessage)));
    }

    alertDiv.append(
        $("<button></button>")
            .attr("type", "button")
            .addClass("btn-close")
            .attr("data-bs-dismiss", "alert")
            .attr("aria-label", "Close")
    );

    $(placeHolderElemId).empty().append(alertDiv);
}

function CloseAlert(placeHolderElemId) {
    $(placeHolderElemId).empty();
}