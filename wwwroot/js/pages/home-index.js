document.addEventListener('DOMContentLoaded', function () {
    var firstCategory = document.querySelector('.card-title a');
    if (firstCategory) {
        var collapseId = firstCategory.getAttribute('data-bs-target');
        var collapseElement = document.querySelector(collapseId);
        if (collapseElement) {
            new bootstrap.Collapse(collapseElement, {
                toggle: false
            }).show();
        }
    }

    document.querySelectorAll('a[href^="#"]').forEach(function (anchor) {
        anchor.addEventListener('click', function (e) {
            var targetId = this.getAttribute('href');
            if (targetId !== '#') {
                var targetElement = document.querySelector(targetId);
                if (targetElement) {
                    e.preventDefault();
                    window.scrollTo({
                        top: targetElement.offsetTop - 100,
                        behavior: 'smooth'
                    });
                }
            }
        });
    });
});
