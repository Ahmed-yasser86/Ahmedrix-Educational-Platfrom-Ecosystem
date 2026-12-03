function toggleCheckbox(categoryId) {
    var checkbox = document.getElementById('category-' + categoryId);
    if (checkbox) {
        checkbox.checked = !checkbox.checked;
        updateRowStyle(checkbox);
        checkbox.dispatchEvent(new Event('change'));
    }
}

function updateRowStyle(checkbox) {
    var row = checkbox.closest('.category-row');
    if (!row) return;
    if (checkbox.checked) {
        row.classList.add('table-primary');
        row.classList.remove('table-default');
    } else {
        row.classList.remove('table-primary');
        row.classList.add('table-default');
    }
}

document.addEventListener('DOMContentLoaded', function () {
    var checkboxes = document.querySelectorAll('.category-checkbox');
    checkboxes.forEach(function (checkbox) {
        updateRowStyle(checkbox);
        checkbox.addEventListener('change', function () {
            updateRowStyle(this);
        });
    });
});
