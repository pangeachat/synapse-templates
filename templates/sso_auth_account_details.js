/*
  Pangea fork of Synapse's default sso_auth_account_details.js (v1.124.0).
  Delta from upstream: pressing Continue while the async username
  availability check is pending remembers the submit intent and submits the
  form automatically once the check passes. Upstream silently swallows the
  first click and requires a second one.
  - Once a username is available, it also asks the module's name check
  (synapse-pangea-chat `name_checks/username_check.py`) and shows a refused
  username before the person submits (client#10023). Any failure of that
  call allows the username: the server checks it again on submit.
  - An answer for a username the person has since changed is ignored
  (`checkSeq`), since the name check can take a few seconds.
  - User-facing strings come from the catalog via PangeaL10n.t (see l10n.js and
  .github/instructions/localization.instructions.md), not from string literals.
*/
const usernameField = document.getElementById("field-username");
const usernameOutput = document.getElementById("field-username-output");
const form = document.getElementById("form");

// needed to validate on change event when no input was changed
let needsValidation = true;
let isValid = false;
// Pangea: set when the user tried to submit while validation was pending;
// the availability-check callback completes the submission.
let submitPending = false;
// Pangea: bumped on every validation; a check answers only if still current.
let checkSeq = 0;

function throttle(fn, wait) {
    let timeout;
    const throttleFn = function() {
        const args = Array.from(arguments);
        if (timeout) {
            clearTimeout(timeout);
        }
        timeout = setTimeout(fn.bind.apply(fn, [null].concat(args)), wait);
    };
    throttleFn.cancelQueued = function() {
        clearTimeout(timeout);
    };
    return throttleFn;
}

// Pangea: whether the server's name check refuses this username. Resolves
// true only on an explicit refusal; anything else (check off, rate limited,
// down) lets the username through, and the server checks again on submit.
function checkNameRefused(username) {
    const uri = '/_synapse/client/pangea/v1/username_check?username=' + encodeURIComponent(username);
    return fetch(uri, {"credentials": "same-origin"}).then(function(response) {
        if (!response.ok) {
            return false;
        }
        return response.json().then(function(json) {
            return json.allowed === false;
        });
    }).catch(function() {
        return false;
    });
}

function checkUsernameAvailable(username) {
    let check_uri = 'check?username=' + encodeURIComponent(username);
    return fetch(check_uri, {
        // include the cookie
        "credentials": "same-origin",
    }).then(function(response) {
        if(!response.ok) {
            // for non-200 responses, raise the body of the response as an exception
            return response.text().then((text) => { throw new Error(text); });
        } else {
            return response.json();
        }
    }).then(function(json) {
        if(json.error) {
            return {message: json.error};
        } else if(json.available) {
            return checkNameRefused(username).then(function(refused) {
                if (refused) {
                    return {message: PangeaL10n.t("accountDetails.errorNameRefused")};
                }
                return {available: true};
            });
        } else {
            return {message: PangeaL10n.t("accountDetails.errorNotAvailable", {username: username})};
        }
    });
}

const allowedUsernameCharacters = new RegExp("^[a-z0-9\\.\\_\\-\\/\\=]+$");

function reportError(error) {
    submitPending = false;
    throttledCheckUsernameAvailable.cancelQueued();
    usernameOutput.innerText = error;
    usernameOutput.classList.add("error");
    usernameField.parentElement.classList.add("invalid");
    usernameField.focus();
}

function validateUsername(username) {
    checkSeq++;
    isValid = false;
    needsValidation = false;
    usernameOutput.innerText = "";
    usernameField.parentElement.classList.remove("invalid");
    usernameOutput.classList.remove("error");
    if (!username) {
        return reportError(PangeaL10n.t("accountDetails.errorRequired"));
    }
    if (username.length > 255) {
        return reportError(PangeaL10n.t("accountDetails.errorTooLong"));
    }
    if (!allowedUsernameCharacters.test(username)) {
        return reportError(PangeaL10n.t("accountDetails.errorInvalidCharacters", {
            allowed_characters: PangeaL10n.t("accountDetails.allowedCharacters"),
        }));
    }
    usernameOutput.innerText = PangeaL10n.t("accountDetails.checking");
    throttledCheckUsernameAvailable(username);
}

function completePendingSubmit() {
    if (submitPending) {
        submitPending = false;
        // Native submit: bypasses the submit listener, so no re-validation loop.
        form.submit();
    }
}

const throttledCheckUsernameAvailable = throttle(function(username) {
    const seq = checkSeq;
    const handleError = function(err) {
        if (seq !== checkSeq) {
            return;
        }
        // don't prevent form submission on error
        usernameOutput.innerText = "";
        isValid = true;
        completePendingSubmit();
    };
    try {
        checkUsernameAvailable(username).then(function(result) {
            if (seq !== checkSeq) {
                return;
            }
            if (!result.available) {
                reportError(result.message);
            } else {
                isValid = true;
                usernameOutput.innerText = "";
                completePendingSubmit();
            }
        }, handleError);
    } catch (err) {
        handleError(err);
    }
}, 500);

form.addEventListener("submit", function(evt) {
    if (needsValidation) {
        submitPending = true;
        validateUsername(usernameField.value);
        evt.preventDefault();
        return;
    }
    if (!isValid) {
        submitPending = true;
        evt.preventDefault();
        usernameField.focus();
        return;
    }
});
usernameField.addEventListener("input", function(evt) {
    submitPending = false;
    validateUsername(usernameField.value);
});
usernameField.addEventListener("change", function(evt) {
    if (needsValidation) {
        validateUsername(usernameField.value);
    }
});
