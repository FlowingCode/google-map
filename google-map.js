import { Polymer } from '@polymer/polymer/lib/legacy/polymer-fn.js';
import { html } from '@polymer/polymer/lib/utils/html-tag.js';
import { IronResizableBehavior } from '@polymer/iron-resizable-behavior/iron-resizable-behavior.js';
import './google-map-marker.js';
import '@flowingcode/google-apis/google-maps-api.js';
import { MarkerClusterer } from "@googlemaps/markerclusterer";
import { kml as kmlToGeoJson } from '@tmcw/togeojson';

// HTML allowed in KML descriptions: formatting elements only, with the listed attributes.
// Any other element is unwrapped (its text and allowed children are kept), except for the
// ones in KML_HTML_DROPPED, which are removed with their contents.
const KML_HTML_ELEMENTS = new Map([
  ['a', ['href', 'title']],
  ['img', ['src', 'alt', 'title', 'width', 'height']],
  ['td', ['colspan', 'rowspan']],
  ['th', ['colspan', 'rowspan']],
]);
['b', 'blockquote', 'br', 'center', 'code', 'div', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'li', 'ol', 'p', 'pre', 'small', 'span', 'strong', 'sub', 'sup', 'table',
  'tbody', 'tfoot', 'thead', 'tr', 'u', 'ul'].forEach((name) => KML_HTML_ELEMENTS.set(name, []));
const KML_HTML_DROPPED = new Set(['embed', 'iframe', 'math', 'noscript', 'object', 'script',
  'select', 'style', 'svg', 'template', 'textarea', 'title']);

// Returns the URL resolved against baseUrl, or null unless it is http(s) or mailto.
function safeKmlUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch (e) {
    return null;
  }
}

// Builds a sanitized copy of the HTML of a KML description. The HTML is parsed into an inert
// document, and only allowed elements, attributes and text are copied into new nodes, so the
// result is never parsed again.
function sanitizeKmlHtml(html, baseUrl) {
  const copy = (source, target) => {
    source.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        target.appendChild(document.createTextNode(node.textContent));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const name = node.localName.toLowerCase();
        if (KML_HTML_DROPPED.has(name)) {
          return;
        }
        const attributes = KML_HTML_ELEMENTS.get(name);
        if (!attributes) {
          copy(node, target);
          return;
        }
        const element = document.createElement(name);
        attributes.forEach((attribute) => {
          let value = node.getAttribute(attribute);
          if (value !== null && (attribute === 'href' || attribute === 'src')) {
            value = safeKmlUrl(value, baseUrl);
          }
          if (value !== null) {
            element.setAttribute(attribute, value);
          }
        });
        if (name === 'a') {
          element.setAttribute('target', '_blank');
          element.setAttribute('rel', 'noopener noreferrer');
        }
        copy(node, element);
        target.appendChild(element);
      }
    });
  };
  const fragment = document.createDocumentFragment();
  copy(new DOMParser().parseFromString(html, 'text/html').body, fragment);
  return fragment;
}

// Cluster renderer that always uses google.maps.Marker, for maps without a Map ID.
// Same icon as the legacy branch of markerclusterer's DefaultRenderer (2.6.2).
const LEGACY_CLUSTER_RENDERER = {
  render({ count, position }, stats) {
    const color = count > Math.max(10, stats.clusters.markers.mean) ? "#ff0000" : "#0000ff";
    const svg = `<svg fill="${color}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="50" height="50">
<circle cx="120" cy="120" opacity=".6" r="70" />
<circle cx="120" cy="120" opacity=".3" r="90" />
<circle cx="120" cy="120" opacity=".2" r="110" />
<text x="50%" y="50%" style="fill:#fff" text-anchor="middle" font-size="50" dominant-baseline="middle" font-family="roboto,arial,sans-serif">${count}</text>
</svg>`;
    return new google.maps.Marker({
      position,
      zIndex: Number(google.maps.Marker.MAX_ZINDEX) + count,
      title: `Cluster of ${count} markers`,
      icon: {
        url: `data:image/svg+xml;base64,${btoa(svg)}`,
        anchor: new google.maps.Point(25, 25),
      },
    });
  }
};

/* Copyright (c) 2015 Google Inc. All rights reserved. */
/**
The `google-map` element renders a Google Map.

<b>Example</b>:

    <style>
      google-map {
        height: 600px;
      }
    </style>
    <google-map latitude="37.77493" longitude="-122.41942" api-key="1234"></google-map>

<b>Example</b> - add markers to the map and ensure they're in view:

    <google-map latitude="37.77493" longitude="-122.41942" fit-to-markers>
      <google-map-marker latitude="37.779" longitude="-122.3892"
          draggable="true" title="Go Giants!"></google-map-marker>
      <google-map-marker latitude="37.777" longitude="-122.38911"></google-map-marker>
    </google-map>

<b>Example</b>:

    <google-map disable-default-ui zoom="15"></google-map>
    <script>
      var map = document.querySelector('google-map');
      map.latitude = 37.77493;
      map.longitude = -122.41942;
      map.addEventListener('google-map-ready', function(e) {
        alert('Map loaded!');
      });
    </script>

<b>Example</b> - with Google directions, using data-binding inside another Polymer element

    <google-map map="{{map}}"></google-map>
    <google-map-directions map="[[map]]"
        start-address="San Francisco" end-address="Mountain View">
    </google-map-directions>

Disable dragging by adding `draggable="false"` on the `google-map` element.

<b>Example</b> - loading the Maps API from another origin (China)

    <google-map maps-url="http://maps.google.cn/maps/api/js?callback=%%callback%%">

###  Tips

If you're seeing the message "You have included the Google Maps API multiple times on this page. This may cause unexpected errors." it probably means you're loading other maps elements on the page (`<google-maps-directions>`). Each maps element must include the same set of configuration options (`apiKey`, `clientId`, `language`, `version`, etc.) so the Maps API is loaded from the same URL.

@demo demo/index.html
@demo demo/polys.html
@demo demo/kml.html
*/
Polymer({
  _template: html`
    <style>
      :host {
        position: relative;
        display: block;
        height: 100%;
      }

      #map {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        left: 0;
      }

      #map div[role="dialog"] button[class="gm-ui-hover-effect"] span {
        background-color: #000;
      }
    </style>

    <google-maps-api id="api" api-key="[[apiKey]]" client-id="[[clientId]]" version="[[version]]" signed-in="[[signedIn]]" language="[[language]]" on-api-load="_mapApiLoaded" maps-url="[[mapsUrl]]">
    </google-maps-api>

    <div id="map"></div>

    <iron-selector id="selector" multi="[[!singleInfoWindow]]" selected-attribute="open" activate-event="google-map-marker-open" on-google-map-marker-close="_deselectMarker">
      <slot id="markers" name="markers"></slot>
    </iron-selector>

    <slot id="objects" name="objects"></slot>
`,

  is: 'google-map',

  /**
   * Fired when the Maps API has fully loaded.
   *
   * @event google-map-ready
   */

  /**
   * Fired when the user clicks on the map (but not when they click on a marker, infowindow, or
   * other object). Requires the clickEvents attribute to be true.
   *
   * @event google-map-click
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired when the user double-clicks on the map. Note that the google-map-click event will also fire,
   * right before this one. Requires the clickEvents attribute to be true.
   *
   * @event google-map-dblclick
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired repeatedly while the user drags the map. Requires the dragEvents attribute to be true.
   *
   * @event google-map-drag
   */

  /**
   * Fired when the user stops dragging the map. Requires the dragEvents attribute to be true.
   *
   * @event google-map-dragend
   */

  /**
   * Fired when the user starts dragging the map. Requires the dragEvents attribute to be true.
   *
   * @event google-map-dragstart
   */

  /**
   * Fired whenever the user's mouse moves over the map container. Requires the mouseEvents attribute to
   * be true.
   *
   * @event google-map-mousemove
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired when the user's mouse exits the map container. Requires the mouseEvents attribute to be true.
   *
   * @event google-map-mouseout
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired when the user's mouse enters the map container. Requires the mouseEvents attribute to be true.
   *
   * @event google-map-mouseover
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired when the DOM `contextmenu` event is fired on the map container. Requires the clickEvents
   * attribute to be true.
   *
   * @event google-map-rightclick
   * @param {google.maps.MouseEvent} event The mouse event.
   */

  /**
   * Fired when the map becomes idle after panning or zooming.
   *
   * @event google-map-idle
   */

  /**
   * Fired when the viewport lat/lng bounds change. 
   *
   * @event google-map-bounds_changed
   */

  /**
   * Polymer properties for the google-map custom element.
   */
  properties: {
    /**
     * A Maps API key. To obtain an API key, see https://developers.google.com/maps/documentation/javascript/tutorial#api_key.
     */
    apiKey: String,

    /**
     * Overrides the origin the Maps API is loaded from. Defaults to `https://maps.googleapis.com`.
     */
    mapsUrl: {
      type: String,
      // Initial value set in google-maps-api.
    },

    /**
     * A Maps API for Business Client ID. To obtain a Maps API for Business Client ID, see https://developers.google.com/maps/documentation/business/.
     * If set, a Client ID will take precedence over an API Key.
     */
    clientId: String,

    /**
     * A latitude to center the map on.
     */
    latitude: {
      type: Number,
      value: 37.77493,
      notify: true,
      reflectToAttribute: true,
    },

    /**
     * A Maps API object.
     */
    map: {
      type: Object,
      notify: true,
      value: null,
    },

    /**
     * A longitude to center the map on.
     */
    longitude: {
      type: Number,
      value: -122.41942,
      notify: true,
      reflectToAttribute: true,
    },

    /**
     * URL of a KML file to load.
     *
     * The file is fetched and rendered by the browser, so it must be served from the same
     * origin or with CORS headers. Points, lines, polygons and their styles are supported;
     * KMZ, NetworkLink, GroundOverlay and 3D geometries are not. Clicking a feature opens an
     * InfoWindow with its name and description; the HTML of the description is sanitized,
     * keeping only basic formatting, links and images.
     */
    kml: {
      type: String,
      value: null,
      observer: '_loadKml',
    },

    /**
     * If set, the map viewport is not changed to fit the contents of the KML file.
     */
    kmlPreserveViewport: {
      type: Boolean,
      value: false,
    },

    /**
     * A zoom level to set the map to.
     */
    zoom: {
      type: Number,
      value: 10,
      observer: '_zoomChanged',
      notify: true,
    },

    /**
     * When set, the map is created with a tilt of 0, ignoring the `tilt` property.
     * Only has an effect on vector maps (with a Map ID): raster maps always show
     * a top-down view.
     */
    noAutoTilt: {
      type: Boolean,
      value: false,
    },

    /**
     * Tilt value to set to the (vector) map if supported.   
     * See https://developers.google.com/maps/documentation/javascript/webgl/tilt-rotation
     */
    tilt: {
      type: Number,
      value: 0,
      observer: '_tiltChanged',
      notify: true,
    },
    
    /**
     * Heading(rotation) value to set to the (vector) map if supported.  
     * See https://developers.google.com/maps/documentation/javascript/webgl/tilt-rotation 
     */
    heading: {
      type: Number,
      value: 0,
      observer: '_headingChanged',
      notify: true,
    },

    /**
     * Map type to display. One of 'roadmap', 'satellite', 'hybrid', 'terrain'.
     */
    mapType: {
      type: String,
      value: 'roadmap', // roadmap, satellite, hybrid, terrain,
      observer: '_mapTypeChanged',
      notify: true,
    },

    /**
     * Version of the Google Maps API to use.
     *
     * Defaults to the quarterly channel. Avoid pinning a specific version: Google deletes
     * old versions and then silently serves the default (weekly) channel instead.
     * See https://developers.google.com/maps/documentation/javascript/versions
     * See release notes https://developers.google.com/maps/documentation/javascript/releases
     */
    version: {
      type: String,
      value: 'quarterly',
    },

    /**
     * If set, removes the map's default UI controls.
     */
    disableDefaultUi: {
      type: Boolean,
      value: false,
      observer: '_disableDefaultUiChanged',
    },

    /**
     * If set, removes the map's 'map type' UI controls.
     */
    disableMapTypeControl: {
      type: Boolean,
      value: false,
      observer: '_disableMapTypeControlChanged',
    },

    /**
     * If set, removes the map's 'street view' UI controls.
     */
    disableStreetViewControl: {
      type: Boolean,
      value: false,
      observer: '_disableStreetViewControlChanged',
    },

    /**
     * If set, removes the map's 'rotate' UI controls.
     */
     disableRotateControl: {
      type: Boolean,
      value: false,
      observer: '_disableRotateControlChanged',
    },

    /**
     * If set, removes the map's 'full screen' UI controls.
     */
     disableFullScreenControl: {
      type: Boolean,
      value: false,
      observer: '_disableFullScreenControlChanged',
    },

    /**
     * If set, removes the map's 'zoom' UI controls.
     */
    disableZoomControl: {
      type: Boolean,
      value: false,
      observer: '_disableZoomControlChanged',
    },

    /**
     * If set, removes the map's 'scale' UI controls.
     */
    disableScaleControl: {
      type: Boolean,
      value: false,
      observer: '_disableScaleControlChanged',
    },

    /**
     * If set, the zoom level is set such that all markers (google-map-marker children) are brought into view.
     */
    fitToMarkers: {
      type: Boolean,
      value: false,
      observer: '_fitToMarkersChanged',
    },

    /**
     * If true, prevent the user from zooming the map interactively.
     */
    disableZoom: {
      type: Boolean,
      value: false,
      observer: '_disableZoomChanged',
    },

    /**
     * If set, custom styles can be applied to the map.
     * For style documentation see https://developers.google.com/maps/documentation/javascript/reference#MapTypeStyle
     */
    styles: {
      type: Array,
      value() { return []; },
    },

    /**
     * A maximum zoom level which will be displayed on the map.
     */
    maxZoom: {
      type: Number,
      observer: '_maxZoomChanged',
    },

    /**
     * A minimum zoom level which will be displayed on the map.
     */
    minZoom: {
      type: Number,
      observer: '_minZoomChanged',
    },

    /**
     * If true, sign-in is enabled.
     * See https://developers.google.com/maps/documentation/javascript/signedin#enable_sign_in
     */
    signedIn: {
      type: Boolean,
      value: false,
    },

    /**
     * The localized language to load the Maps API with. For more information
     * see https://developers.google.com/maps/documentation/javascript/basics#Language
     *
     * Note: the Maps API defaults to the preffered language setting of the browser.
     * Use this parameter to override that behavior.
     */
    language: {
      type: String,
    },

    /**
     * When true, map *click events are automatically registered.
     */
    clickEvents: {
      type: Boolean,
      value: false,
      observer: '_clickEventsChanged',
    },

    /**
     * When true, map drag* events are automatically registered.
     */
    dragEvents: {
      type: Boolean,
      value: false,
      observer: '_dragEventsChanged',
    },

    /**
     * When true, map mouse* events are automatically registered.
     */
    mouseEvents: {
      type: Boolean,
      value: false,
      observer: '_mouseEventsChanged',
    },

    /**
     * Additional map options for google.maps.Map constructor.
     * Use to specify additional options we do not expose as
     * properties.
     * Ex: `<google-map additional-map-options='{"mapTypeId":"satellite"}'>`
     *
     * Note, you can't use API enums like `google.maps.ControlPosition.TOP_RIGHT`
     * when using this property as an HTML attribute. Instead, use the actual
     * value (e.g. `3`) or set `.additionalMapOptions` in JS rather than using
     * the attribute.
     */
    additionalMapOptions: {
      type: Object,
      value() { return {}; },
    },

    /**
     * The markers on the map.
     */
    markers: {
      type: Array,
      value() { return []; },
      readOnly: true,
    },

    /**
     * The non-marker objects on the map.
     */
    objects: {
      type: Array,
      value() { return []; },
      readOnly: true,
    },

    /**
     * If set, all other info windows on markers are closed when opening a new one.
     */
    singleInfoWindow: {
      type: Boolean,
      value: false,
    },

    /**
     * If set, the custom style associated with that Map ID is applied.
     * see https://developers.google.com/maps/documentation/javascript/reference/map?hl=en#MapOptions.mapId
     *
     * Required by `google-map-advanced-marker`. When a Map ID is set, the `styles` property
     * is not applied: styling is controlled from the Google Cloud console instead.
     */
    mapId: {
      type: String,
    },

    /**
     * Size in pixels of the controls appearing on the map. 
     * If set, control's size will be updated with this value, if not, default value will be used. 
     * Must be specified when creating the map.
     * See https://developers.google.com/maps/documentation/javascript/reference/map#MapOptions.controlSize
     */
    controlSize: {
      type: Number,
    },

    /**
     * If set to true, markers will be shown as clusters.
     */
    enableMarkersClustering: {
      type: Boolean,
      value: false,
    },

    /**
     * Markers cluster.
     * See https://developers.google.com/maps/documentation/javascript/marker-clustering 
     */
    markerCluster: {
      type: Object,
      value: null
    },

    /**
     * Custom renderer definition for markers clustering.
     */
    customRenderer: {
      type: Object,
      value: null
    }, 

    /** 
    * Custom controls buttons to be added to the map. 
    */
      customControls: {
        type: Array,
        value: null,
        observer: '_loadCustomControls',
      },
  },

  listeners: {
    'iron-resize': 'resize',
  },

  observers: [
    '_debounceUpdateCenter(latitude, longitude)',
  ],

  attached() {
    this._initGMap();
  },

  detached() {
    if (this._markersChildrenListener) {
      this.unlisten(this.$.selector, 'items-changed', '_updateMarkers');
      this._markersChildrenListener = null;
    }
    if (this._objectsMutationObserver) {
      this._objectsMutationObserver.disconnect();
      this._objectsMutationObserver = null;
    }
  },

  behaviors: [
    IronResizableBehavior,
  ],

  _skipRobotoLoading() {
		var head = document.getElementsByTagName('head')[0];

		// Save the original method
		var insertBefore = head.insertBefore;

		// Replace it
		head.insertBefore = function(newElement, referenceElement) {

			if (newElement.href && newElement.href.indexOf('//fonts.googleapis.com/css?family=Roboto') > -1) {
				// Prevented Roboto from loading
				return;
			}
			insertBefore.call(head, newElement, referenceElement);
		};
	},

  _initGMap() {
    if (this.map) {
      return; // already initialized
    }
    if (this.$.api.libraryLoaded !== true) {
      return; // api not loaded
    }
    if (!this.isAttached) {
      return; // not attached
    }

    this._skipRobotoLoading();
    this.map = new google.maps.Map(this.$.map, this._getMapOptions());
    this._listeners = {};
    this._updateCenter();
    this._loadKml();
    this._updateMarkers();
    this._loadMarkersCluster();
    this._updateObjects();
    this._addMapListeners();
    this._loadCustomControls();
    this.fire('google-map-ready');
  },

  _mapApiLoaded() {
    this._initGMap();
  },

  _getMapOptions() {
    const mapOptions = {
      zoom: this.zoom,
      tilt: this.noAutoTilt ? 0 : this.tilt,
      heading: this.heading,
      mapTypeId: this.mapType,
      disableDefaultUI: this.disableDefaultUi,
      mapTypeControl: !this.disableDefaultUi && !this.disableMapTypeControl,
      streetViewControl: !this.disableDefaultUi && !this.disableStreetViewControl,
      rotateControl: !this.disableDefaultUi && !this.disableRotateControl,
      fullscreenControl: !this.disableDefaultUi && !this.disableFullScreenControl,
      zoomControl: !this.disableDefaultUi && !this.disableZoomControl,
      scaleControl: !this.disableDefaultUi && !this.disableScaleControl,
      disableDoubleClickZoom: this.disableZoom,
      scrollwheel: !this.disableZoom,
      styles: this.styles,
      maxZoom: Number(this.maxZoom),
      minZoom: Number(this.minZoom),
      mapId: this.mapId,
      controlSize: this.controlSize,      
      enableMarkersClustering: this.enableMarkersClustering,
    };

    // Only override the default if set.
    // We use getAttribute here because the default value of this.draggable = false even when not set.
    if (this.getAttribute('draggable') != null) {
      mapOptions.draggable = this.draggable;
    }
    // Styles cannot be set together with a Map ID (Maps API logs a warning and ignores them).
    if (this.mapId) {
      delete mapOptions.styles;
    }
    for (const p in this.additionalMapOptions) { mapOptions[p] = this.additionalMapOptions[p]; }

    return mapOptions;
  },

  _attachChildrenToMap(children) {
    if (this.map) {
      for (var i = 0, child; child = children[i]; ++i) {
        child.map = this.map;
      }
    }
  },

  // watch for future updates to marker objects
  _observeMarkers() {
    // Watch for future updates.
    if (this._markersChildrenListener) {
      return;
    }
    this._markersChildrenListener = this.listen(this.$.selector, 'items-changed', '_updateMarkers');
  },

  _updateMarkers() {
    if(this.map) {
      const newMarkers = Array.prototype.slice.call(this.$.markers.assignedNodes({ flatten: true }));

      // do not recompute if markers have not been added or removed
      if (newMarkers.length === this.markers.length) {
        const added = newMarkers.filter(m => this.markers && this.markers.indexOf(m) === -1);
        if (added.length === 0) {
          // set up observer first time around
          if (!this._markersChildrenListener) {
            this._observeMarkers();
          }
          return;
        }
      }

      this._observeMarkers();

      this.markers = this._setMarkers(newMarkers);

      // Set the map on each marker and zoom viewport to ensure they're in view.
      this._attachChildrenToMap(this.markers);
      if (this.fitToMarkers) {
        this._fitToMarkersChanged();
      }

      // make sure markers in cluster are updated if clustering is enabled
      if(this.enableMarkersClustering && this.markerCluster){
        this.markerCluster.markers = this.markers;
        this.markerCluster.render();
      }
    }
  },

  // watch for future updates to non-marker objects
  _observeObjects() {
    if (this._objectsMutationObserver) {
      return;
    }
    this._objectsMutationObserver = new MutationObserver(this._updateObjects.bind(this));
    this._objectsMutationObserver.observe(this, {
      childList: true,
    });
  },

  _updateObjects() {
    const newObjects = Array.prototype.slice.call(this.$.objects.assignedNodes({ flatten: true }));

    // Do not recompute if objects have not been added or removed.
    if (newObjects.length === this.objects.length) {
      const added = newObjects.filter(o => this.objects.indexOf(o) === -1);
      if (added.length === 0) {
        // Set up observer first time around.
        this._observeObjects();
        return;
      }
    }

    this._observeObjects();
    this._setObjects(newObjects);
    this._attachChildrenToMap(this.objects);
  },

  /**
   * Clears all markers from the map.
   *
   * @method clear
   */
  clear() {
    for (var i = 0, m; m = this.markers[i]; ++i) {
      m.setMap(null);
    }
  },

  /**
   * Explicitly resizes the map, updating its center. This is useful if the
   * map does not show after you have unhidden it.
   *
   * @method resize
   */
  resize() {
    if (this.map) {
      // saves and restores latitude/longitude because resize can move the center
      const oldLatitude = this.latitude;
      const oldLongitude = this.longitude;
      google.maps.event.trigger(this.map, 'resize');
      this.latitude = oldLatitude; // restore because resize can move our center
      this.longitude = oldLongitude;

      if (this.fitToMarkers) { // we might not have a center if we are doing fit-to-markers
        this._fitToMarkersChanged();
      }
    }
  },

  _loadKml() {
    if (!this.map) {
      return; // _initGMap() calls this again once the map is created
    }
    this._clearKml();
    if (!this.kml) {
      return;
    }

    const url = this.kml;
    const token = this._kmlToken = {};
    fetch(url)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`${response.status} ${response.statusText}`);
        }
        return response.text().then((text) => ({ text, finalUrl: response.url }));
      })
      .then(({ text, finalUrl }) => {
        if (token !== this._kmlToken) {
          return; // superseded by a newer kml value
        }
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        if (doc.getElementsByTagName('parsererror').length > 0) {
          throw new Error('Invalid KML file');
        }
        // relative URLs in the KML file are relative to the file (after redirects), not to the page
        this._kmlBaseUrl = new URL(finalUrl || url, document.baseURI).href;
        const geoJson = kmlToGeoJson(doc);
        geoJson.features.forEach((feature) => {
          const properties = feature.properties || {};
          if (properties.icon) {
            properties.icon = safeKmlUrl(properties.icon, this._kmlBaseUrl);
          }
        });
        this._renderKml(geoJson);
      })
      .catch((error) => {
        if (token !== this._kmlToken) {
          return;
        }
        console.error(`google-map: unable to load KML from ${url}`, error);
        this.fire('google-map-kml-error', { url, error });
      });
  },

  _renderKml(geoJson) {
    const layer = this._kmlLayer = new google.maps.Data({ map: this.map });
    layer.setStyle((feature) => this._getKmlFeatureStyle(feature));
    layer.addListener('click', (event) => this._openKmlInfoWindow(event));
    const features = layer.addGeoJson(geoJson);

    if (!this.kmlPreserveViewport && !(this.fitToMarkers && this.markers.length > 0)) {
      const bounds = new google.maps.LatLngBounds();
      features.forEach((feature) => {
        const geometry = feature.getGeometry();
        if (geometry) {
          geometry.forEachLatLng((latLng) => bounds.extend(latLng));
        }
      });
      if (!bounds.isEmpty()) {
        if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
          this.map.setCenter(bounds.getCenter()); // a single point: keep the current zoom
        } else {
          this.map.fitBounds(bounds);
        }
      }
    }
  },

  _getKmlFeatureStyle(feature) {
    const style = {};
    const set = (option, property) => {
      const value = feature.getProperty(property);
      if (value !== undefined && value !== null) {
        style[option] = value;
      }
    };
    set('strokeColor', 'stroke');
    set('strokeWeight', 'stroke-width');
    set('strokeOpacity', 'stroke-opacity');
    set('fillColor', 'fill');
    set('fillOpacity', 'fill-opacity');

    const icon = feature.getProperty('icon');
    if (icon) {
      // KML icons are drawn 32px wide at scale 1, whatever the image size
      const size = 32 * (feature.getProperty('icon-scale') ?? 1);
      style.icon = { url: icon, scaledSize: new google.maps.Size(size, size) };
    }
    return style;
  },

  _openKmlInfoWindow(event) {
    const name = event.feature.getProperty('name');
    const description = event.feature.getProperty('description');
    this.fire('google-map-kml-click', { feature: event.feature, latLng: event.latLng });
    if (!name && !description) {
      return;
    }

    const content = document.createElement('div');
    if (name) {
      const title = document.createElement('b');
      title.textContent = name;
      content.appendChild(title);
    }
    if (description) {
      const body = document.createElement('div');
      // togeojson returns {@type, value} for descriptions with HTML markup
      const html = typeof description === 'object' ? description.value : description;
      body.appendChild(sanitizeKmlHtml(html, this._kmlBaseUrl));
      content.appendChild(body);
    }

    this._kmlInfoWindow = this._kmlInfoWindow || new google.maps.InfoWindow();
    this._kmlInfoWindow.setContent(content);
    this._kmlInfoWindow.setPosition(event.latLng);
    this._kmlInfoWindow.open(this.map);
  },

  _clearKml() {
    this._kmlToken = null;
    if (this._kmlLayer) {
      this._kmlLayer.setMap(null);
      this._kmlLayer = null;
    }
    if (this._kmlInfoWindow) {
      this._kmlInfoWindow.close();
    }
  },

  _debounceUpdateCenter() {
    this.debounce('updateCenter', this._updateCenter);
  },

  _updateCenter() {
    this.cancelDebouncer('updateCenter');

    if (this.map && this.latitude !== undefined && this.longitude !== undefined) {
      // allow for latitude and longitude to be String-typed, but still Number valued
      const lati = Number(this.latitude);
      if (isNaN(lati)) {
        throw new TypeError('latitude must be a number');
      }
      const longi = Number(this.longitude);
      if (isNaN(longi)) {
        throw new TypeError('longitude must be a number');
      }

      const newCenter = new google.maps.LatLng(lati, longi);
      let oldCenter = this.map.getCenter();

      if (!oldCenter) {
        // If the map does not have a center, set it right away.
        this.map.setCenter(newCenter);
      } else {
        // Using google.maps.LatLng returns corrected lat/lngs.
        oldCenter = new google.maps.LatLng(oldCenter.lat(), oldCenter.lng());

        // If the map currently has a center, slowly pan to the new one.
        if (!oldCenter.equals(newCenter)) {
          this.map.panTo(newCenter);
        }
      }
    }
  },

  _zoomChanged() {
    if (this.map) {
      this.map.setZoom(Number(this.zoom));
    }
  },

  _tiltChanged() {
  	if (this.map) {
      this.map.setTilt(Number(this.tilt));
    }
  },
  
  _headingChanged() {
    if (this.map) {
      this.map.setHeading(Number(this.heading));
    }
  },

  _idleEvent() {
    if (this.map) {
      this._forwardEvent('idle');
    } else {
      this._clearListener('idle');
    }
  },

  _clickEventsChanged() {
    if (this.map) {
      if (this.clickEvents) {
        this._forwardEvent('click');
        this._forwardEvent('dblclick');
        this._forwardEvent('rightclick');
      } else {
        this._clearListener('click');
        this._clearListener('dblclick');
        this._clearListener('rightclick');
      }
    }
  },

  _dragEventsChanged() {
    if (this.map) {
      if (this.dragEvents) {
        this._forwardEvent('drag');
        this._forwardEvent('dragend');
        this._forwardEvent('dragstart');
      } else {
        this._clearListener('drag');
        this._clearListener('dragend');
        this._clearListener('dragstart');
      }
    }
  },

  _mouseEventsChanged() {
    if (this.map) {
      if (this.mouseEvents) {
        this._forwardEvent('mousemove');
        this._forwardEvent('mouseout');
        this._forwardEvent('mouseover');
      } else {
        this._clearListener('mousemove');
        this._clearListener('mouseout');
        this._clearListener('mouseover');
      }
    }
  },

  _maxZoomChanged() {
    if (this.map) {
      this.map.setOptions({ maxZoom: Number(this.maxZoom) });
    }
  },

  _minZoomChanged() {
    if (this.map) {
      this.map.setOptions({ minZoom: Number(this.minZoom) });
    }
  },

  _mapTypeChanged() {
    if (this.map) {
      this.map.setMapTypeId(this.mapType);
    }
  },

  _disableDefaultUiChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ disableDefaultUI: this.disableDefaultUi });
  },

  _disableMapTypeControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ mapTypeControl: !this.disableMapTypeControl });
  },

  _disableStreetViewControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ streetViewControl: !this.disableStreetViewControl });
  },

  _disableRotateControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ rotateControl: !this.disableRotateControl });
  },

  _disableFullScreenControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ fullscreenControl: !this.disableFullScreenControl });
  },
  
  _disableZoomControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ zoomControl: !this.disableZoomControl });
  },

  _disableScaleControlChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({ scaleControl: !this.disableScaleControl });
  },
  	
  _disableZoomChanged() {
    if (!this.map) {
      return;
    }
    this.map.setOptions({
      disableDoubleClickZoom: this.disableZoom,
      scrollwheel: !this.disableZoom,
    });
  },

  _loadMarkersCluster() {
    if(this.map && this.enableMarkersClustering) {		
      let options = {
        map: this.map,
        markers: this.markers
      };
      if (typeof this.customRenderer === 'string') {
        options.renderer = eval(this.customRenderer);
      } else if (!(this.mapId || (this.additionalMapOptions && this.additionalMapOptions.mapId))) {
        // Without a Map ID, advanced markers can't be used, but the default renderer
        // still draws cluster icons as advanced markers when the marker library is loaded.
        options.renderer = LEGACY_CLUSTER_RENDERER;
      }
      this.markerCluster = new MarkerClusterer(options);
    }
  },

  _loadCustomControls() {
    if(this.map && this.customControls) {
      for (var i = 0, control; control = this.customControls[i]; ++i) {
        const customControlDiv = document.createElement("div");
        const customControlSlot = document.createElement("slot");
        customControlSlot.name = "customControlSlot_" + control.id;		 
        customControlDiv.appendChild(customControlSlot);
        this.map.controls[google.maps.ControlPosition[control.position]].push(customControlDiv);	   
      }
    }
  },

  _removeCustomControls() {
    if(this.map && this.customControls) {
      this.customControls = null;
      this.shadowRoot.querySelectorAll('[name^="customControlSlot_"]').forEach(controlSlot => controlSlot.parentElement.remove());
      this.querySelectorAll('[slot^="customControlSlot_"]').forEach(controlButton => controlButton.remove());
    }
  },

  attributeChanged(attrName) {
    if (!this.map) {
      return;
    }
    // Cannot use *Changed watchers for native properties.
    switch (attrName) {
      case 'draggable':
        this.map.setOptions({ draggable: this.draggable });
        break;
    }
  },

  _fitToMarkersChanged() {
    // TODO(ericbidelman): respect user's zoom level.

    if (this.map && this.fitToMarkers && this.markers.length > 0) {
      const latLngBounds = new google.maps.LatLngBounds();
      for (var i = 0, m; m = this.markers[i]; ++i) {
        latLngBounds.extend(new google.maps.LatLng(m.latitude, m.longitude));
      }

      // For one marker, don't alter zoom, just center it.
      if (this.markers.length > 1) {
        this.map.fitBounds(latLngBounds);
      }

      this.map.setCenter(latLngBounds.getCenter());
    }
  },

  _addMapListeners() {
    google.maps.event.addListener(this.map, 'center_changed', () => {
      const center = this.map.getCenter();
      this.latitude = center.lat();
      this.longitude = center.lng();
    });

    google.maps.event.addListener(this.map, 'zoom_changed', () => {
      this.zoom = this.map.getZoom();
    });

    google.maps.event.addListener(this.map, 'maptypeid_changed', () => {
      this.mapType = this.map.getMapTypeId();
    });

    google.maps.event.addListener(this.map, 'tilt_changed', () => {
      this.tilt = this.map.getTilt();
    });
    
    google.maps.event.addListener(this.map, 'heading_changed', () => {
      this.heading = this.map.getHeading();
    });

    this._clickEventsChanged();
    this._dragEventsChanged();
    this._mouseEventsChanged();
    this._idleEvent();

    google.maps.event.addListener(this.map, 'bounds_changed', () => {
      this.fire('google-map-bounds_changed', this.map.getBounds());
    });
  },

  _clearListener(name) {
    if (this._listeners[name]) {
      google.maps.event.removeListener(this._listeners[name]);
      this._listeners[name] = null;
    }
  },

  _forwardEvent(name) {
    this._listeners[name] = google.maps.event.addListener(this.map, name, (event) => {
      this.fire(`google-map-${name}`, event);
    });
  },

  _deselectMarker(e, detail) {
    // If singleInfoWindow is set, update iron-selector's selected attribute to be null.
    // Else remove the marker from iron-selector's selected array.
	if (this.$.selector.indexOf) {
		const markerIndex = this.$.selector.indexOf(e.target);

		if (this.singleInfoWindow) {
		  this.$.selector.selected = null;
		} else if (this.$.selector.selectedValues) {
		  this.$.selector.selectedValues = this.$.selector.selectedValues.filter(i => i !== markerIndex);
		}
	}
  },
});
