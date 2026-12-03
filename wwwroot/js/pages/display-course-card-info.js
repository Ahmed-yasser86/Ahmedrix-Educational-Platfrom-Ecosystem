$(function () {
    var subscribeBtn = $('#subscribeBtn');
    if (!subscribeBtn.length) {
        return;
    }

    var categoryId = subscribeBtn.data('category-id');
    if (!categoryId) {
        return;
    }

    $.ajax({
        type: "GET",
        url: "/Categories/IsUserSubscribed",
        data: { categoryId: categoryId },
        success: function (data) {
            updateButton(data.isSubscribed);
        },
        error: function () {
            $.ajax({
                type: "GET",
                url: "/Categories/IsUserSubscribed/" + categoryId,
                success: function (data2) {
                    updateButton(data2.isSubscribed);
                }
            });
        }
    });

    subscribeBtn.on('click', function (e) {
        e.preventDefault();

        var originalHtml = subscribeBtn.html();
        subscribeBtn.prop('disabled', true).html('<i class="fas fa-spinner fa-spin me-2"></i>');

        var token = $('#antiForgeryForm input[name="__RequestVerificationToken"]').val();

        $.ajax({
            type: "POST",
            url: "/Categories/ToggleSubscription",
            data: {
                __RequestVerificationToken: token,
                categoryId: categoryId
            },
            success: function (result) {
                if (result.success) {
                    updateButton(result.isSubscribed);
                    showMessage(result.message, 'success');
                } else if (result.requiresLogin) {
                    window.location.href = '/Account/Login?returnUrl=' + encodeURIComponent(window.location.pathname);
                } else {
                    showMessage(result.message, 'error');
                }
            },
            error: function () {
                $.ajax({
                    type: "POST",
                    url: "/Categories/ToggleSubscription/" + categoryId,
                    data: { __RequestVerificationToken: token },
                    success: function (result2) {
                        if (result2 && result2.success) {
                            updateButton(result2.isSubscribed);
                            showMessage(result2.message, 'success');
                        } else {
                            showMessage('Failed to connect to server', 'error');
                        }
                    },
                    error: function () {
                        showMessage('Failed to connect to server', 'error');
                    }
                });
            },
            complete: function () {
                subscribeBtn.prop('disabled', false).html(originalHtml);
            }
        });
    });

    function updateButton(isSubscribed) {
        if (isSubscribed) {
            subscribeBtn.html('<i class="fas fa-check me-2"></i> Subscribed')
                .removeClass('btn-primary').addClass('btn-success')
                .attr('title', 'Click to unsubscribe');
        } else {
            subscribeBtn.html('<i class="fas fa-plus-circle me-2"></i> Subscribe')
                .removeClass('btn-success').addClass('btn-primary')
                .attr('title', 'Click to subscribe');
        }
    }

    function showMessage(text, type) {
        $('.alert-notification').remove();

        var safeType = type === 'success' ? 'success' : 'danger';
        var iconClass = safeType === 'success' ? 'fa-check-circle' : 'fa-exclamation-circle';

        var alertDiv = $('<div></div>')
            .addClass('alert alert-' + safeType + ' alert-notification alert-dismissible fade show')
            .css({ position: 'fixed', top: '20px', right: '20px', zIndex: 9999, minWidth: '300px' });

        alertDiv.append($('<i></i>').addClass('fas ' + iconClass + ' me-2'));
        alertDiv.append(document.createTextNode(String(text == null ? '' : text)));
        alertDiv.append(
            $('<button></button>')
                .attr('type', 'button')
                .addClass('btn-close')
                .attr('data-bs-dismiss', 'alert')
                .attr('aria-label', 'Close')
        );

        $('body').append(alertDiv);

        setTimeout(function () {
            alertDiv.alert('close');
        }, 3000);
    }
});
