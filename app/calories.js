// Local state for the in-memory log
var entries = {};
// Track enter-triggered submissions to avoid double submits on blur
var submittedOnKeydown = false;
// Track the entry being edited (day and index)
var selectedDay = null;
var selectedIndex = null;
// Track whether we're logging food or an allergy
var currentEntryType = "food";
// Skip the next blur-triggered submit when clearing the input
var skipBlurOnce = false;

// Functions to run when the document loads
window.onload = function() {
	// Initialize
	init();
}

function getDay(date) {
	// Use ISO style dates for reliable sorting
	return date.toISOString().slice(0, 10);
}

// Set the install hint based on platform
function updateInstallHint() {
	const hint = document.getElementById("installHint");
	if (!hint) {
		return;
	}
	if (isAppInstalled()) {
		hint.style.display = "none";
		return;
	}
	hint.style.display = "block";
	hint.textContent = buildInstallHint();
}

function buildInstallHint() {
	const ua = navigator.userAgent || "";
	const isIOS = /(iPhone|iPad|iPod)/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
	const isAndroid = /Android/i.test(ua);
	const isWindows = /Windows NT/i.test(ua);
	const isMacDesktop = /Macintosh/i.test(ua) && !isIOS && !isAndroid;
	const isEdge = /\sEdg\//.test(ua);
	const isChrome = /Chrome\//.test(ua) && !isEdge;

	if (isIOS) {
		return "Install this app on iPhone: Share → More → Add to Home Screen.";
	}
	if (isAndroid) {
		return "Install this app on Android: in Chrome, tap ⋮ and choose Add to Home screen.";
	}
	if (isMacDesktop) {
		return "Install this app on macOS: use File → Add to Dock.";
	}
	if (isWindows) {
		if (isEdge) {
			return "Install this app on Windows: in Edge, go to Settings and more → Apps → Install this site as an app.";
		}
		if (isChrome) {
			return "Install this app on Windows: in Chrome, open ⋮ and pick Install app.";
		}
		return "Install this app on Windows: in Chrome or Edge, use the browser menu to install the site as an app.";
	}
	return "Install this app from your browser menu: add it to your home screen or dock.";
}

function isAppInstalled() {
	if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) {
		return true;
	}
	// iOS Safari exposes standalone state via navigator.standalone
	if (typeof navigator !== "undefined" && navigator.standalone) {
		return true;
	}
	return false;
}

// Format a stored date as a readable label
function formatDayLabel(isoDate) {
	return new Date(isoDate + "T00:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

// Initialize
function init() {
	// Load any saved entries from localStorage
	entries = loadEntries();
	// Update the page
	updatePage();
	// Hide the help on secondary hits
	if (!hasEntries()) {
		hideLog();
		showHelp();
	}
	// Clear the iPhone URL header
	setTimeout("clearUrl();", 100);
	// Setup some actions
	setupEvents();
	attachLogClickHandler();
	setupTypeToggle();
	setupExportLink();
	updateInstallHint();
}

// Function to update the page based on the current user data
function updatePage() {
	// Update the report on the page
	document.getElementById("entries").innerHTML = renderLog();
	const input = document.getElementById("foodInput");
	// Hide the help if we have entries
	if (hasEntries()) {
		hideHelp();
		showLog();
	} else {
		hideLog();
		showHelp();
	}
	// Scroll the URL off the iPhone
	clearUrl();
	// Remove focus
	input.blur();
	// Clear the input
	input.value = '';
}

// Build the HTML for the grouped log
function renderLog() {
	const dates = Object.keys(entries).sort().reverse();
	let output = "";
	for (let i = 0; i < dates.length; i++) {
		const day = dates[i];
		const foods = entries[day] || [];
		if (foods.length === 0) {
			continue;
		}
		output += "<div class='day'>\n";
		output += "  <div class='day-title'>" + formatDayLabel(day) + "</div>\n";
		output += "  <ul>\n";
		for (let f = 0; f < foods.length; f++) {
			const entry = normalizeEntry(foods[f]);
			const isSelected = selectedDay === day && selectedIndex === f;
			const isAllergy = entry.type === "allergy";
			const liClass = "entry" + (isSelected ? " selected" : "") + (isAllergy ? " allergy" : "");
			output += "    <li class='" + liClass + "' data-day='" + day + "' data-index='" + f + "'>";
			output += "<span class='entry-text' data-day='" + day + "' data-index='" + f + "'>" + escapeHtml(entry.text || "") + "</span>";
			output += "</li>\n";
		}
		output += "  </ul>\n";
		output += "</div>\n";
	}
	return output;
}

function hasEntries() {
	const dates = Object.keys(entries);
	for (let i = 0; i < dates.length; i++) {
		const foods = entries[dates[i]] || [];
		if (foods.length > 0) {
			return true;
		}
	}
	return false;
}

// Wire up the food/allergy toggle
function setupTypeToggle() {
	const toggle = document.getElementById("entryTypeToggle");
	if (!toggle) {
		return;
	}
	updateTypeToggle();
	toggle.addEventListener("click", function() {
		toggleEntryType();
		const input = document.getElementById("foodInput");
		if (input) {
			input.focus();
		}
	});
}

// Wire up export link
function setupExportLink() {
	const link = document.getElementById("exportLink");
	if (!link) {
		return;
	}
	link.addEventListener("click", function(e) {
		e.preventDefault();
		exportEntriesToClipboard();
	});
}

function exportEntriesToClipboard() {
	const normalized = normalizeEntries(entries);
	const prompt = buildAIPrompt(normalized);
	const json = JSON.stringify(normalized, null, 2);
	if (navigator && navigator.clipboard && navigator.clipboard.writeText) {
		navigator.clipboard.writeText(prompt).catch(function(err) {
			console.warn("Clipboard write failed", err);
		});
		return;
	}
	// Fallback for older browsers
	const textarea = document.createElement("textarea");
	textarea.value = prompt;
	document.body.appendChild(textarea);
	textarea.select();
	try {
		document.execCommand("copy");
	} catch (err) {
		console.warn("ExecCommand copy failed", err);
	}
	document.body.removeChild(textarea);
}

function buildAIPrompt(data) {
	const json = JSON.stringify(data, null, 2);
	return [
		"Analyze this food and allergy log for possible correlations.",
		"Look for patterns where certain foods precede allergy entries the same day or shortly after.",
		"Surface hypotheses, confidence, and caveats; be concise and cautious about causation.",
		"Data follows in JSON:",
		"",
		"```json",
		json,
		"```"
	].join("\n");
}

function toggleEntryType() {
	currentEntryType = currentEntryType === "food" ? "allergy" : "food";
	updateTypeToggle();
}

function updateTypeToggle() {
	const toggle = document.getElementById("entryTypeToggle");
	const input = document.getElementById("foodInput");
	if (!toggle || !input) {
		return;
	}
	const isFood = currentEntryType === "food";
	toggle.textContent = isFood ? "♨︎" : "⚠";
	toggle.title = isFood ? "Food" : "Allergy";
	toggle.setAttribute("aria-pressed", isFood ? "true" : "false");
	input.placeholder = isFood ? "What food?" : "What allergy?";
}

function setupEvents() {
	const input = document.getElementById("foodInput");
	const clearButton = document.getElementById("clearInput");
	if (clearButton) {
		clearButton.addEventListener("mousedown", function(e) {
			e.preventDefault();
			skipBlurOnce = true;
		});
		clearButton.addEventListener("click", function(e) {
			e.preventDefault();
			skipBlurOnce = true;
			clearInputValue();
		});
	}
	
	// Add event listeners to the input element
	input.addEventListener("keydown", function(e) {
	  if (e.key === "Enter") {
		e.preventDefault();
		submittedOnKeydown = true;
		submitForm();
		setTimeout(function() {
			if (hasEntries()) {
				hideHelp();
				showLog();
			} else {
				hideLog();
				showHelp();
			}
		}, 50);
		input.blur();
	  }
	});
	
	input.addEventListener("blur", handleInputBlur);
	input.addEventListener("focus", handleInputFocus);
}

function handleInputBlur() {
	if (skipBlurOnce) {
		skipBlurOnce = false;
		return;
	}
	if (submittedOnKeydown) {
		// Skip submitting again when blur follows Enter
		submittedOnKeydown = false;
		setTimeout(function() {
			if (hasEntries()) {
				hideHelp();
				showLog();
			} else {
				hideLog();
				showHelp();
			}
		}, 100);
		return;
	}
	submitForm();
	setTimeout(function() {
		if (hasEntries()) {
			hideHelp();
			showLog();
		} else {
			hideLog();
			showHelp();
		}
	}, 100);
}

function handleInputFocus() {
}

function clearInputValue() {
	const input = document.getElementById("foodInput");
	if (!input) {
		return;
	}
	input.value = '';
	input.focus();
}

// Function to show the help if this is not the first hit
function showHelp() {
	document.getElementById("help").style.display = "block";
	// Move the bookmark div
	//setTimeout(function () {
	//}, 300);
}

// Function to hide the help
function hideHelp() {
	document.getElementById("help").style.display = "none";
}

function showLog() {
	document.getElementById("log").style.display = "block";
}

function hideLog() {
	document.getElementById("log").style.display = "none";
}

// Function to clear the URL header on iPhone
function clearUrl() {
	window.scrollTo(0, 1);
}

// Function to submit the form
function submitForm() {
	console.log("Submitted");
	// Grab a pointer to the element	
	var foodInput = document.getElementById("foodInput");
	// Grab the input
	var raw = foodInput.value.trim();
	// If editing and input is cleared, delete the entry
	if (raw === "" && selectedDay !== null && selectedIndex !== null && Array.isArray(entries[selectedDay])) {
		entries[selectedDay].splice(selectedIndex, 1);
		saveEntries(entries);
		selectedDay = null;
		selectedIndex = null;
		currentEntryType = "food";
		updateTypeToggle();
		updatePage();
		return;
	}
	// If the input is not blank
	if (raw != "") {
		var entryObject = { text: raw, type: currentEntryType };
		// If we're editing an existing entry
		if (selectedDay !== null && selectedIndex !== null && Array.isArray(entries[selectedDay])) {
			entries[selectedDay][selectedIndex] = entryObject;
		} else {
			// Figure out todays date
			var today = getDay(new Date());
			// Create the day array if needed
			if (!Array.isArray(entries[today])) {
				entries[today] = [];
			}
			// Add the food to the start of the day
			entries[today].unshift(entryObject);
		}
		// Save the updated entries
		saveEntries(entries);
		// Clear selection
		selectedDay = null;
		selectedIndex = null;
		// Reset type to food after logging an entry
		currentEntryType = "food";
		updateTypeToggle();
		// Update the page
		updatePage();
	}
}

// Escape HTML entities in user text
function escapeHtml(text) {
	return text
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/\"/g, "&quot;")
		.replace(/\'/g, "&#039;");
}

// Ensure entries consistently include text and type
function normalizeEntry(entry) {
	if (entry && typeof entry === "object" && !Array.isArray(entry)) {
		return {
			text: typeof entry.text === "string" ? entry.text : "",
			type: entry.type === "allergy" ? "allergy" : "food"
		};
	}
	if (typeof entry === "string") {
		return { text: entry, type: "food" };
	}
	return { text: "", type: "food" };
}

// Load entries from localStorage with a safe fallback
function loadEntries() {
	try {
		var raw = localStorage.getItem("foodLogEntries");
		if (!raw) {
			return {};
		}
		var parsed = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
			return {};
		}
		return normalizeEntries(parsed);
	} catch (e) {
		console.warn("Unable to read saved entries, starting fresh.", e);
		return {};
	}
}

// Convert any legacy string entries into typed entry objects
function normalizeEntries(data) {
	var normalized = {};
	var changed = false;
	Object.keys(data).forEach(function(day) {
		if (!Array.isArray(data[day])) {
			normalized[day] = [];
			changed = true;
			return;
		}
		normalized[day] = data[day].map(function(entry) {
			var clean = normalizeEntry(entry);
			if (typeof entry === "string" || entry.text !== clean.text || entry.type !== clean.type) {
				changed = true;
			}
			return clean;
		});
	});
	if (changed) {
		saveEntries(normalized);
	}
	return normalized;
}

// Save entries to localStorage
function saveEntries(data) {
	try {
		localStorage.setItem("foodLogEntries", JSON.stringify(data));
	} catch (e) {
		console.warn("Unable to save entries.", e);
	}
}

// Handle clicking a log item to edit it
function attachLogClickHandler() {
	var log = document.getElementById("entries");
	log.addEventListener("click", function(e) {
		// Edit text clicked
		if (!e.target.matches(".entry-text")) {
			return;
		}
		var day = e.target.getAttribute("data-day");
		var idx = parseInt(e.target.getAttribute("data-index"), 10);
		if (!Array.isArray(entries[day]) || isNaN(idx)) {
			return;
		}
		selectedDay = day;
		selectedIndex = idx;
		// Populate the input with the selected entry
		var input = document.getElementById("foodInput");
		var entry = normalizeEntry(entries[day][idx]);
		entries[day][idx] = entry;
		input.value = entry.text || "";
		currentEntryType = entry.type;
		updateTypeToggle();
		// Highlight selection
		document.querySelectorAll("#entries li.selected").forEach(function(el) {
			el.classList.remove("selected");
		});
		var li = e.target.closest("li.entry");
		if (li) {
			li.classList.add("selected");
		}
		// Focus the input for editing
		input.focus();
	});
}

// PHP like date function (from www.phpjs.org)
function date ( format, timestamp ) {
	// http://kevin.vanzonneveld.net
	// +   original by: Carlos R. L. Rodrigues (http://www.jsfromhell.com)
	// +      parts by: Peter-Paul Koch (http://www.quirksmode.org/js/beat.html)
	// +   improved by: Kevin van Zonneveld (http://kevin.vanzonneveld.net)
	// +   improved by: MeEtc (http://yass.meetcweb.com)
	// +   improved by: Brad Touesnard
	// +   improved by: Tim Wiel
	// +   improved by: Bryan Elliott
	// +   improved by: Brett Zamir (http://brett-zamir.me)
	// +   improved by: David Randall
	// +      input by: Brett Zamir (http://brett-zamir.me)
	// +   bugfixed by: Kevin van Zonneveld (http://kevin.vanzonneveld.net)
	// +   improved by: Brett Zamir (http://brett-zamir.me)
	// +   improved by: Brett Zamir (http://brett-zamir.me)
	// +  derived from: gettimeofday
	// +      input by: majak
	// +   bugfixed by: majak
	// +   bugfixed by: Kevin van Zonneveld (http://kevin.vanzonneveld.net)
	// %        note 1: Uses global: php_js to store the default timezone
	// *     example 1: date('H:m:s \\m \\i\\s \\m\\o\\n\\t\\h', 1062402400);
	// *     returns 1: '09:09:40 m is month'
	// *     example 2: date('F j, Y, g:i a', 1062462400);
	// *     returns 2: 'September 2, 2003, 2:26 am'
	// *     example 3: date('Y W o', 1062462400);
	// *     returns 3: '2003 36 2003'
	// *     example 4: x = date('Y m d', (new Date()).getTime()/1000); // 2009 01 09
	// *     example 4: (x+'').length == 10
	// *     returns 4: true
	// *     example 5: date('W', 1104534000);
	// *     returns 5: '53'

	var that = this;
	var jsdate=(
		(typeof(timestamp) == 'undefined') ? new Date() : // Not provided
		(typeof(timestamp) == 'number') ? new Date(timestamp*1000) : // UNIX timestamp
		new Date(timestamp) // Javascript Date()
	); // , tal=[]
	var pad = function (n, c){
		if ( (n = n + "").length < c ) {
		    return new Array(++c - n.length).join("0") + n;
		} else {
		    return n;
		}
	};
	var _dst = function (t) {
		// Calculate Daylight Saving Time (derived from gettimeofday() code)
		var dst=0;
		var jan1 = new Date(t.getFullYear(), 0, 1, 0, 0, 0, 0);  // jan 1st
		var june1 = new Date(t.getFullYear(), 6, 1, 0, 0, 0, 0); // june 1st
		var temp = jan1.toUTCString();
		var jan2 = new Date(temp.slice(0, temp.lastIndexOf(' ')-1));
		temp = june1.toUTCString();
		var june2 = new Date(temp.slice(0, temp.lastIndexOf(' ')-1));
		var std_time_offset = (jan1 - jan2) / (1000 * 60 * 60);
		var daylight_time_offset = (june1 - june2) / (1000 * 60 * 60);
 
		if (std_time_offset === daylight_time_offset) {
		    dst = 0; // daylight savings time is NOT observed
		} else {
		    // positive is southern, negative is northern hemisphere
		    var hemisphere = std_time_offset - daylight_time_offset;
		    if (hemisphere >= 0) {
		        std_time_offset = daylight_time_offset;
		    }
		    dst = 1; // daylight savings time is observed
		}
		return dst;
	};
	var ret = '';
	var txt_weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday",
		"Thursday", "Friday", "Saturday"];
	var txt_ordin = {1: "st", 2: "nd", 3: "rd", 21: "st", 22: "nd", 23: "rd", 31: "st"};
	var txt_months =  ["", "January", "February", "March", "April",
		"May", "June", "July", "August", "September", "October", "November",
		"December"];
 
	var f = {
		// Day
		    d: function (){
		        return pad(f.j(), 2);
		    },
		    D: function (){
		        var t = f.l();
		        return t.substr(0,3);
		    },
		    j: function (){
		        return jsdate.getDate();
		    },
		    l: function (){
		        return txt_weekdays[f.w()];
		    },
		    N: function (){
		        //return f.w() + 1;
		        return f.w() ? f.w() : 7;
		    },
		    S: function (){
		        return txt_ordin[f.j()] ? txt_ordin[f.j()] : 'th';
		    },
		    w: function (){
		        return jsdate.getDay();
		    },
		    z: function (){
		        return (jsdate - new Date(jsdate.getFullYear() + "/1/1")) / 864e5 >> 0;
		    },
 
		// Week
		    W: function (){
 
		        var a = f.z(), b = 364 + f.L() - a;
		        var nd2, nd = (new Date(jsdate.getFullYear() + "/1/1").getDay() || 7) - 1;
 
		        if (b <= 2 && ((jsdate.getDay() || 7) - 1) <= 2 - b){
		            return 1;
		        } 
		        if (a <= 2 && nd >= 4 && a >= (6 - nd)){
		            nd2 = new Date(jsdate.getFullYear() - 1 + "/12/31");
		            return that.date("W", Math.round(nd2.getTime()/1000));
		        }
		        
		        var w = (1 + (nd <= 3 ? ((a + nd) / 7) : (a - (7 - nd)) / 7) >> 0);
 
		        return (w ? w : 53);
		    },
 
		// Month
		    F: function (){
		        return txt_months[f.n()];
		    },
		    m: function (){
		        return pad(f.n(), 2);
		    },
		    M: function (){
		        var t = f.F();
		        return t.substr(0,3);
		    },
		    n: function (){
		        return jsdate.getMonth() + 1;
		    },
		    t: function (){
		        var n;
		        if ( (n = jsdate.getMonth() + 1) == 2 ){
		            return 28 + f.L();
		        }
		        if ( n & 1 && n < 8 || !(n & 1) && n > 7 ){
		            return 31;
		        }
		        return 30;
		    },
 
		// Year
		    L: function (){
		        var y = f.Y();
		        return (!(y & 3) && (y % 1e2 || !(y % 4e2))) ? 1 : 0;
		    },
		    o: function (){
		        if (f.n() === 12 && f.W() === 1) {
		            return jsdate.getFullYear()+1;
		        }
		        if (f.n() === 1 && f.W() >= 52) {
		            return jsdate.getFullYear()-1;
		        }
		        return jsdate.getFullYear();
		    },
		    Y: function (){
		        return jsdate.getFullYear();
		    },
		    y: function (){
		        return (jsdate.getFullYear() + "").slice(2);
		    },
 
		// Time
		    a: function (){
		        return jsdate.getHours() > 11 ? "pm" : "am";
		    },
		    A: function (){
		        return f.a().toUpperCase();
		    },
		    B: function (){
		        // peter paul koch:
		        var off = (jsdate.getTimezoneOffset() + 60)*60;
		        var theSeconds = (jsdate.getHours() * 3600) +
		                         (jsdate.getMinutes() * 60) +
		                          jsdate.getSeconds() + off;
		        var beat = Math.floor(theSeconds/86.4);
		        if (beat > 1000) {
		            beat -= 1000;
		        }
		        if (beat < 0) {
		            beat += 1000;
		        }
		        if ((String(beat)).length == 1) {
		            beat = "00"+beat;
		        }
		        if ((String(beat)).length == 2) {
		            beat = "0"+beat;
		        }
		        return beat;
		    },
		    g: function (){
		        return jsdate.getHours() % 12 || 12;
		    },
		    G: function (){
		        return jsdate.getHours();
		    },
		    h: function (){
		        return pad(f.g(), 2);
		    },
		    H: function (){
		        return pad(jsdate.getHours(), 2);
		    },
		    i: function (){
		        return pad(jsdate.getMinutes(), 2);
		    },
		    s: function (){
		        return pad(jsdate.getSeconds(), 2);
		    },
		    u: function (){
		        return pad(jsdate.getMilliseconds()*1000, 6);
		    },
 
		// Timezone
		    e: function () {
/*                var abbr='', i=0;
		        if (this.php_js && this.php_js.default_timezone) {
		            return this.php_js.default_timezone;
		        }
		        if (!tal.length) {
		            tal = this.timezone_abbreviations_list();
		        }
		        for (abbr in tal) {
		            for (i=0; i < tal[abbr].length; i++) {
		                if (tal[abbr][i].offset === -jsdate.getTimezoneOffset()*60) {
		                    return tal[abbr][i].timezone_id;
		                }
		            }
		        }
*/
		        return 'UTC';
		    },
		    I: function (){
		        return _dst(jsdate);
		    },
		    O: function (){
		       var t = pad(Math.abs(jsdate.getTimezoneOffset()/60*100), 4);
		       t = (jsdate.getTimezoneOffset() > 0) ? "-"+t : "+"+t;
		       return t;
		    },
		    P: function (){
		        var O = f.O();
		        return (O.substr(0, 3) + ":" + O.substr(3, 2));
		    },
		    T: function () {
/*                var abbr='', i=0;
		        if (!tal.length) {
		            tal = that.timezone_abbreviations_list();
		        }
		        if (this.php_js && this.php_js.default_timezone) {
		            for (abbr in tal) {
		                for (i=0; i < tal[abbr].length; i++) {
		                    if (tal[abbr][i].timezone_id === this.php_js.default_timezone) {
		                        return abbr.toUpperCase();
		                    }
		                }
		            }
		        }
		        for (abbr in tal) {
		            for (i=0; i < tal[abbr].length; i++) {
		                if (tal[abbr][i].offset === -jsdate.getTimezoneOffset()*60) {
		                    return abbr.toUpperCase();
		                }
		            }
		        }
*/
		        return 'UTC';
		    },
		    Z: function (){
		       return -jsdate.getTimezoneOffset()*60;
		    },
 
		// Full Date/Time
		    c: function (){
		        return f.Y() + "-" + f.m() + "-" + f.d() + "T" + f.h() + ":" + f.i() + ":" + f.s() + f.P();
		    },
		    r: function (){
		        return f.D()+', '+f.d()+' '+f.M()+' '+f.Y()+' '+f.H()+':'+f.i()+':'+f.s()+' '+f.O();
		    },
		    U: function (){
		        return Math.round(jsdate.getTime()/1000);
		    }
	};
 
	return format.replace(/[\\]?([a-zA-Z])/g, function (t, s){
		if ( t!=s ){
		    // escaped
		    ret = s;
		} else if (f[s]){
		    // a date function exists
		    ret = f[s]();
		} else {
		    // nothing special
		    ret = s;
		}
		return ret;
	});
}
