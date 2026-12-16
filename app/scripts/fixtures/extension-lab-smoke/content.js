// Local QA fixture: no network calls or permissions beyond the example.com content script.
const marker = document.createElement('p')
marker.id = 'nitorel-extension-smoke'
marker.textContent = 'Nitorel Extension Lab: content script OK'
marker.style.cssText = 'padding:12px;border:2px solid green;color:green;background:white;'
document.body.prepend(marker)
