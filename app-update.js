(function () {
    const appBuildId = window.__APP_BUILD_ID__;
    const prompt = document.getElementById('app-update-prompt');
    const reloadButton = document.getElementById('app-update-reload');
    const laterButton = document.getElementById('app-update-later');
    let updateDismissed = false;
    let checkInProgress = false;
    let serviceWorkerUpdateRequested = false;
    let registration = null;
    let hadController = Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);

    if (!appBuildId || !prompt || !reloadButton || !laterButton || location.protocol === 'file:') return;

    const showUpdatePrompt = () => {
        if (!updateDismissed) prompt.classList.remove('hidden');
    };

    reloadButton.addEventListener('click', async () => {
        reloadButton.disabled = true;
        reloadButton.textContent = 'Preparing...';

        try {
            if (registration) {
                await registration.update();
                const installingWorker = registration.installing || registration.waiting;
                if (installingWorker && installingWorker.state !== 'activated') {
                    await new Promise(resolve => {
                        let timeoutId;
                        const finish = () => {
                            if (installingWorker.state === 'activated' || installingWorker.state === 'redundant') {
                                window.clearTimeout(timeoutId);
                                installingWorker.removeEventListener('statechange', finish);
                                resolve();
                            }
                        };
                        timeoutId = window.setTimeout(() => {
                            installingWorker.removeEventListener('statechange', finish);
                            resolve();
                        }, 10000);
                        installingWorker.addEventListener('statechange', finish);
                        finish();
                    });
                }
            }
        } catch (error) {
            console.warn('Unable to prepare the app update:', error);
        }

        window.location.reload();
    });
    laterButton.addEventListener('click', () => {
        updateDismissed = true;
        prompt.classList.add('hidden');
    });

    async function checkForUpdate() {
        if (checkInProgress || !navigator.onLine || document.visibilityState === 'hidden') return;
        checkInProgress = true;

        try {
            const response = await fetch(`../build-version.json?check=${Date.now()}`, { cache: 'no-store' });
            if (!response.ok) throw new Error(`Build version check failed with HTTP ${response.status}`);

            const deployment = await response.json();
            if (typeof deployment.buildId !== 'string' || !deployment.buildId) {
                throw new Error('Build version response did not contain a valid buildId');
            }

            if (deployment.buildId !== appBuildId) {
                showUpdatePrompt();
                if (registration && !serviceWorkerUpdateRequested) {
                    serviceWorkerUpdateRequested = true;
                    registration.update().catch(error => {
                        serviceWorkerUpdateRequested = false;
                        console.warn('Service worker update check failed:', error);
                    });
                }
            }
        } catch (error) {
            console.warn('Unable to check for app updates:', error);
        } finally {
            checkInProgress = false;
        }
    }

    if ('serviceWorker' in navigator) {
        window.setAppUpdateRegistration = value => {
            registration = value;
        };

        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (hadController) showUpdatePrompt();
            hadController = true;
        });

        navigator.serviceWorker.getRegistration()
            .then(value => {
                registration = value;
            })
            .catch(error => {
                console.warn('Unable to access the service worker registration:', error);
            });
    }

    window.addEventListener('load', checkForUpdate);
    window.addEventListener('focus', checkForUpdate);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
    });
    window.setInterval(checkForUpdate, 60_000);
})();
