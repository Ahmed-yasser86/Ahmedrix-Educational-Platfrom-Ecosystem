(function () {
    function updateSelectionCount() {
        var table = document.getElementById('usersTable');
        if (!table) return;
        var selectedCheckboxes = document.querySelectorAll('.user-checkbox:checked');
        var totalUsers = parseInt(table.getAttribute('data-total-users') || '0', 10);
        var selectedCount = selectedCheckboxes.length;
        var remainingCount = Math.max(totalUsers - selectedCount, 0);

        var selectedEl = document.getElementById('selectedCount');
        var remainingEl = document.getElementById('remainingCount');
        if (selectedEl) selectedEl.textContent = selectedCount;
        if (remainingEl) remainingEl.textContent = remainingCount;

        var selectAllCheckbox = document.getElementById('selectAllUsers');
        if (!selectAllCheckbox) return;
        if (totalUsers > 0 && selectedCount === totalUsers) {
            selectAllCheckbox.checked = true;
            selectAllCheckbox.indeterminate = false;
        } else if (selectedCount > 0) {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = true;
        } else {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = false;
        }
    }

    document.addEventListener('DOMContentLoaded', function () {
        var selectAll = document.getElementById('selectAllUsers');
        if (selectAll) {
            selectAll.addEventListener('change', function () {
                var checkboxes = document.querySelectorAll('.user-checkbox');
                var isChecked = this.checked;
                checkboxes.forEach(function (checkbox) { checkbox.checked = isChecked; });
                updateSelectionCount();
            });
        }

        document.querySelectorAll('.user-checkbox').forEach(function (checkbox) {
            checkbox.addEventListener('change', updateSelectionCount);
        });

        var showSelectedOnly = document.getElementById('showSelectedOnly');
        if (showSelectedOnly) {
            showSelectedOnly.addEventListener('change', function () {
                var rows = document.querySelectorAll('#usersTable tbody tr');
                var onlySelected = this.checked;
                rows.forEach(function (row) {
                    var checkbox = row.querySelector('.user-checkbox');
                    row.style.display = !onlySelected || (checkbox && checkbox.checked) ? '' : 'none';
                });
            });
        }

        document.querySelectorAll('#usersTable tbody tr').forEach(function (row) {
            row.addEventListener('click', function (e) {
                if (e.target.type !== 'checkbox') {
                    var checkbox = this.querySelector('.user-checkbox');
                    if (checkbox) {
                        checkbox.checked = !checkbox.checked;
                        checkbox.dispatchEvent(new Event('change'));
                    }
                }
            });
        });

        updateSelectionCount();
    });
})();
