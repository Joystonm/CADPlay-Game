import React, { useRef, useEffect, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { useScene } from '../context/SceneContext'
import * as THREE from 'three'

const EnhancedSurfaceSnapHandler = () => {
  const { camera, scene, raycaster, pointer } = useThree()
  const { selectedObject, transformMode, updateObject, objects } = useScene()
  const snapIndicatorRef = useRef()
  const snapPointRef = useRef(null)
  const snapTypeRef = useRef('surface') // 'surface', 'edge', 'corner'
  const [snapMode, setSnapMode] = useState('surface') // User can toggle between modes

  // Snap sensitivity settings
  const EDGE_SNAP_DISTANCE = 0.3
  const CORNER_SNAP_DISTANCE = 0.4

  useEffect(() => {
    if (snapIndicatorRef.current) {
      snapIndicatorRef.current.visible = false
    }
  }, [])

  const handlePointerMove = (event) => {
    if (transformMode !== 'move' || !selectedObject) {
      if (snapIndicatorRef.current) {
        snapIndicatorRef.current.visible = false
      }
      return
    }

    raycaster.setFromCamera(pointer, camera)

    // Get all meshes except selected object and indicators
    const intersectableObjects = []
    scene.traverse((child) => {
      if (child.isMesh && 
          child.name !== `object-${selectedObject.id}` && 
          !child.name.includes('snap-') &&
          child.name !== 'ground-plane') {
        intersectableObjects.push(child)
      }
    })

    // Add ground plane
    const groundPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      new THREE.MeshBasicMaterial({ visible: false })
    )
    groundPlane.rotation.x = -Math.PI / 2
    groundPlane.position.set(0, 0, 0)
    groundPlane.name = 'ground-plane'
    intersectableObjects.push(groundPlane)

    const intersects = raycaster.intersectObjects(intersectableObjects, false)

    if (intersects.length > 0) {
      const intersection = intersects[0]
      const point = intersection.point
      const normal = intersection.normal
      const intersectedObject = intersection.object

      let snapPosition, snapType

      // Try different snap modes based on user preference
      if (snapMode === 'edge' || snapMode === 'all') {
        const edgeSnap = findNearestEdge(point, intersectedObject)
        if (edgeSnap && edgeSnap.distance < EDGE_SNAP_DISTANCE) {
          snapPosition = calculateSnapPosition(edgeSnap.point, edgeSnap.normal, selectedObject)
          snapType = 'edge'
        }
      }

      if (snapMode === 'corner' || snapMode === 'all') {
        const cornerSnap = findNearestCorner(point, intersectedObject)
        if (cornerSnap && cornerSnap.distance < CORNER_SNAP_DISTANCE) {
          snapPosition = calculateSnapPosition(cornerSnap.point, cornerSnap.normal, selectedObject)
          snapType = 'corner'
        }
      }

      // Fallback to surface snap
      if (!snapPosition) {
        snapPosition = calculateSnapPosition(point, normal, selectedObject)
        snapType = 'surface'
      }

      snapPointRef.current = snapPosition
      snapTypeRef.current = snapType

      // Update snap indicator
      if (snapIndicatorRef.current) {
        snapIndicatorRef.current.position.copy(snapPosition)
        snapIndicatorRef.current.visible = true
        
        // Color coding for different snap types
        const material = snapIndicatorRef.current.material
        if (intersectedObject.name === 'ground-plane') {
          material.color.setHex(0x00ff00) // Green for ground
        } else {
          switch (snapType) {
            case 'edge':
              material.color.setHex(0x0066ff) // Blue for edges
              break
            case 'corner':
              material.color.setHex(0xff0066) // Pink for corners
              break
            default:
              material.color.setHex(0xff6600) // Orange for surfaces
          }
        }
      }
    } else {
      if (snapIndicatorRef.current) {
        snapIndicatorRef.current.visible = false
      }
      snapPointRef.current = null
    }
  }

  const findNearestEdge = (point, object) => {
    // Get object's world position and bounding box
    const objectPosition = object.position
    const boundingBox = getObjectBoundingBox(getObjectFromMesh(object))
    
    if (!boundingBox) return null

    // Calculate edge positions for a box (simplified)
    const edges = []
    const { min, max } = boundingBox

    // Horizontal edges (parallel to X axis)
    edges.push(
      { point: new THREE.Vector3(0, max.y, max.z).add(objectPosition), normal: new THREE.Vector3(0, 1, 0) },
      { point: new THREE.Vector3(0, max.y, min.z).add(objectPosition), normal: new THREE.Vector3(0, 1, 0) },
      { point: new THREE.Vector3(0, min.y, max.z).add(objectPosition), normal: new THREE.Vector3(0, -1, 0) },
      { point: new THREE.Vector3(0, min.y, min.z).add(objectPosition), normal: new THREE.Vector3(0, -1, 0) }
    )

    // Find closest edge
    let closestEdge = null
    let minDistance = Infinity

    edges.forEach(edge => {
      const distance = point.distanceTo(edge.point)
      if (distance < minDistance) {
        minDistance = distance
        closestEdge = { ...edge, distance }
      }
    })

    return closestEdge
  }

  const findNearestCorner = (point, object) => {
    const objectPosition = object.position
    const boundingBox = getObjectBoundingBox(getObjectFromMesh(object))
    
    if (!boundingBox) return null

    const { min, max } = boundingBox

    // Calculate corner positions
    const corners = [
      new THREE.Vector3(min.x, min.y, min.z).add(objectPosition),
      new THREE.Vector3(min.x, min.y, max.z).add(objectPosition),
      new THREE.Vector3(min.x, max.y, min.z).add(objectPosition),
      new THREE.Vector3(min.x, max.y, max.z).add(objectPosition),
      new THREE.Vector3(max.x, min.y, min.z).add(objectPosition),
      new THREE.Vector3(max.x, min.y, max.z).add(objectPosition),
      new THREE.Vector3(max.x, max.y, min.z).add(objectPosition),
      new THREE.Vector3(max.x, max.y, max.z).add(objectPosition)
    ]

    // Find closest corner
    let closestCorner = null
    let minDistance = Infinity

    corners.forEach(corner => {
      const distance = point.distanceTo(corner)
      if (distance < minDistance) {
        minDistance = distance
        closestCorner = { 
          point: corner, 
          normal: new THREE.Vector3(0, 1, 0), // Default upward normal
          distance 
        }
      }
    })

    return closestCorner
  }

  const getObjectFromMesh = (mesh) => {
    // Find the corresponding object data from the mesh name
    const objectId = mesh.name.replace('object-', '')
    return objects.find(obj => obj.id.toString() === objectId)
  }

  const calculateSnapPosition = (intersectionPoint, surfaceNormal, objectToPlace) => {
    const boundingBox = getObjectBoundingBox(objectToPlace)
    if (!boundingBox) return intersectionPoint

    const objectHeight = boundingBox.max.y - boundingBox.min.y
    const objectWidth = Math.max(
      boundingBox.max.x - boundingBox.min.x,
      boundingBox.max.z - boundingBox.min.z
    )

    let offset = new THREE.Vector3()
    
    if (Math.abs(surfaceNormal.y) < 0.5) {
      // Vertical surface
      offset = surfaceNormal.clone().multiplyScalar(objectWidth * 0.5)
    } else {
      // Horizontal surface
      offset = surfaceNormal.clone().multiplyScalar(objectHeight * 0.5)
    }

    return intersectionPoint.clone().add(offset)
  }

  const getObjectBoundingBox = (object) => {
    if (!object) return null

    const boundingBoxes = {
      cube: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
      sphere: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
      cylinder: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
      cone: { min: { x: -0.5, y: -0.5, z: -0.5 }, max: { x: 0.5, y: 0.5, z: 0.5 } },
      torus: { min: { x: -0.7, y: -0.2, z: -0.7 }, max: { x: 0.7, y: 0.2, z: 0.7 } },
      plane: { min: { x: -0.5, y: -0.01, z: -0.5 }, max: { x: 0.5, y: 0.01, z: 0.5 } }
    }

    const bbox = boundingBoxes[object.type] || boundingBoxes.cube
    
    return {
      min: new THREE.Vector3(
        bbox.min.x * object.scale[0],
        bbox.min.y * object.scale[1],
        bbox.min.z * object.scale[2]
      ),
      max: new THREE.Vector3(
        bbox.max.x * object.scale[0],
        bbox.max.y * object.scale[1],
        bbox.max.z * object.scale[2]
      )
    }
  }

  const handleClick = (event) => {
    if (transformMode === 'move' && selectedObject && snapPointRef.current) {
      event.stopPropagation()
      
      updateObject(selectedObject.id, {
        position: [
          snapPointRef.current.x,
          snapPointRef.current.y,
          snapPointRef.current.z
        ]
      })

      console.log(`🎯 ${snapTypeRef.current} snap: Object moved to`, snapPointRef.current)
    }
  }

  const handleKeyPress = (event) => {
    if (transformMode === 'move' && selectedObject) {
      switch (event.key.toLowerCase()) {
        case 's':
          setSnapMode('surface')
          console.log('📐 Snap mode: Surface')
          break
        case 'e':
          setSnapMode('edge')
          console.log('📐 Snap mode: Edge')
          break
        case 'c':
          setSnapMode('corner')
          console.log('📐 Snap mode: Corner')
          break
        case 'a':
          setSnapMode('all')
          console.log('📐 Snap mode: All (priority: corner > edge > surface)')
          break
      }
    }
  }

  useEffect(() => {
    const canvas = document.querySelector('canvas')
    if (canvas) {
      canvas.addEventListener('pointermove', handlePointerMove)
      canvas.addEventListener('click', handleClick)
      document.addEventListener('keydown', handleKeyPress)
      
      return () => {
        canvas.removeEventListener('pointermove', handlePointerMove)
        canvas.removeEventListener('click', handleClick)
        document.removeEventListener('keydown', handleKeyPress)
      }
    }
  }, [transformMode, selectedObject, objects, snapMode])

  if (transformMode !== 'move' || !selectedObject) {
    return null
  }

  return (
    <>
      {/* Snap indicator */}
      <mesh ref={snapIndicatorRef} name="snap-indicator">
        <sphereGeometry args={[0.1, 8, 8]} />
        <meshBasicMaterial 
          color="#00ff00" 
          transparent 
          opacity={0.8}
          depthTest={false}
        />
      </mesh>

      {/* Ground plane */}
      <mesh
        position={[0, 0, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        name="ground-plane"
      >
        <planeGeometry args={[50, 50]} />
        <meshBasicMaterial 
          transparent 
          opacity={0}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Snap mode indicator */}
      <group position={[-8, 4, 0]}>
        <mesh>
          <planeGeometry args={[3, 1]} />
          <meshBasicMaterial color="#000000" transparent opacity={0.7} />
        </mesh>
        <mesh position={[0, 0, 0.01]}>
          <textGeometry 
            args={[`Snap: ${snapMode.toUpperCase()}`, { 
              font: null, // You'd need to load a font
              size: 0.2, 
              height: 0.01 
            }]} 
          />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
    </>
  )
}

export default EnhancedSurfaceSnapHandler
