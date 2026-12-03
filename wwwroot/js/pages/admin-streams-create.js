$(function () {
    $('#instructorSelect').change(function () {
        var instructorId = $(this).val();
        var categorySelect = $('#categorySelect');
        if (!instructorId) {
            categorySelect.html('<option value="">-- Choose Instructor First --</option>');
            return;
        }

        $.getJSON(categorySelect.data('categories-url') + '?instructorId=' + encodeURIComponent(instructorId), function (data) {
            var items = '<option value="">-- Select Course --</option>';
            $.each(data, function (i, category) {
                var option = $('<option></option>').val(category.value).text(category.text);
                items += option.prop('outerHTML');
            });
            categorySelect.html(items);
        });
    });
});
