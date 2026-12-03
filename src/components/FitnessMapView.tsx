import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Camera,
  CameraRef,
  GeoJSONSource,
  Layer,
  Map,
  Marker,
  UserLocation,
} from '@maplibre/maplibre-react-native';
import { env } from '../config/env';
import { useTranslation } from '../store/useSettingsStore';
import {
  buildCircleFeatureCollection,
  buildRouteFeatureCollection,
  calculateBoundsFromSegments,
  LatLngPoint,
} from './mapGeoJson';

export interface GeofenceOverlay {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  hysteresisMeters?: number;
  activeInside?: boolean;
}

export interface FitnessMapRef {
  focusPoint: (latitude: number, longitude: number, zoom?: number, durationMs?: number) => void;
  fitRoute: (segments: LatLngPoint[][]) => void;
}

export interface FitnessMapViewProps {
  initialCenter: LatLngPoint;
  routeSegments?: LatLngPoint[][];
  startCoord?: LatLngPoint | null;
  geofences?: GeofenceOverlay[];
  showsUserLocation?: boolean;
  onMapLongPress?: (coord: LatLngPoint) => void;
}

const FitnessMapView = forwardRef<FitnessMapRef, FitnessMapViewProps>(
  (
    {
      initialCenter,
      routeSegments = [],
      startCoord = null,
      geofences = [],
      showsUserLocation = true,
      onMapLongPress,
    },
    ref
  ) => {
    const { t } = useTranslation();
    const cameraRef = useRef<CameraRef>(null);

    useImperativeHandle(ref, () => ({
      focusPoint(latitude, longitude, zoom = 16.5, durationMs = 700) {
        cameraRef.current?.easeTo({
          center: [longitude, latitude],
          zoom,
          duration: durationMs,
        });
      },
      fitRoute(segments) {
        const bounds = calculateBoundsFromSegments(segments);
        if (bounds) {
          cameraRef.current?.fitBounds(bounds, {
            padding: { top: 64, right: 48, bottom: 64, left: 48 },
            duration: 600,
          });
        }
      },
    }));

    const routeGeoJson = useMemo(
      () => buildRouteFeatureCollection(routeSegments),
      [routeSegments]
    );

    return (
      <Map
        style={styles.map}
        mapStyle={env.mapStyleUrl}
        compass={true}
        attribution={true}
        onLongPress={(event) => {
          const [lng, lat] = event.nativeEvent.lngLat;
          onMapLongPress?.({ latitude: lat, longitude: lng });
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [initialCenter.longitude, initialCenter.latitude],
            zoom: 16,
          }}
        />

        {showsUserLocation ? <UserLocation animated={true} accuracy={true} /> : null}

        {geofences.map((gf) => {
          const hysteresisRadius = gf.radius + (gf.hysteresisMeters ?? 0);
          const innerGeoJson = buildCircleFeatureCollection(
            gf.latitude,
            gf.longitude,
            gf.radius,
            `${gf.id}-inner`
          );
          const outerGeoJson =
            hysteresisRadius > gf.radius
              ? buildCircleFeatureCollection(
                  gf.latitude,
                  gf.longitude,
                  hysteresisRadius,
                  `${gf.id}-hysteresis`
                )
              : null;

          const fillColor = gf.activeInside
            ? 'rgba(40, 167, 69, 0.25)'
            : 'rgba(0, 102, 204, 0.16)';
          const strokeColor = gf.activeInside
            ? 'rgba(40, 167, 69, 0.95)'
            : 'rgba(0, 102, 204, 0.78)';

          return (
            <React.Fragment key={gf.id}>
              {outerGeoJson ? (
                <GeoJSONSource id={`gf-outer-src-${gf.id}`} data={outerGeoJson}>
                  <Layer
                    id={`gf-outer-fill-${gf.id}`}
                    type="fill"
                    paint={{ 'fill-color': 'rgba(108, 117, 125, 0.05)' }}
                  />
                  <Layer
                    id={`gf-outer-line-${gf.id}`}
                    type="line"
                    paint={{
                      'line-color': 'rgba(108, 117, 125, 0.4)',
                      'line-width': 1.5,
                      'line-dasharray': [2, 2],
                    }}
                  />
                </GeoJSONSource>
              ) : null}

              <GeoJSONSource id={`gf-inner-src-${gf.id}`} data={innerGeoJson}>
                <Layer
                  id={`gf-inner-fill-${gf.id}`}
                  type="fill"
                  paint={{ 'fill-color': fillColor }}
                />
                <Layer
                  id={`gf-inner-line-${gf.id}`}
                  type="line"
                  paint={{
                    'line-color': strokeColor,
                    'line-width': 2,
                  }}
                />
              </GeoJSONSource>

              <Marker
                id={`gf-pin-${gf.id}`}
                lngLat={[gf.longitude, gf.latitude]}
                anchor="bottom"
              >
                <View style={styles.geofencePin}>
                  <Text style={styles.geofencePinText} numberOfLines={1}>
                    {gf.name} ({gf.radius}m)
                  </Text>
                </View>
              </Marker>
            </React.Fragment>
          );
        })}

        <GeoJSONSource id="workout-route-src" data={routeGeoJson}>
          <Layer
            id="workout-route-line"
            type="line"
            paint={{
              'line-color': '#0066CC',
              'line-width': 5,
            }}
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
          />
        </GeoJSONSource>

        {startCoord ? (
          <Marker
            id="workout-start-pin"
            lngLat={[startCoord.longitude, startCoord.latitude]}
            anchor="bottom"
          >
            <View style={styles.startPin}>
              <Text style={styles.startPinText}>{t('tracking.startPin')}</Text>
            </View>
          </Marker>
        ) : null}
      </Map>
    );
  }
);

FitnessMapView.displayName = 'FitnessMapView';

export default FitnessMapView;

const styles = StyleSheet.create({
  map: { flex: 1 },
  geofencePin: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    maxWidth: 190,
  },
  geofencePinText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  startPin: {
    backgroundColor: '#16A34A',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  startPinText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
  },
});
